// Gemini vision OCR。抽取规则、CRA 凭证要件字段与 Claude provider 完全共用
// （复用 SYSTEM_PROMPT / toOcrExtraction，见 ocr-claude.ts），只有 API 形状不同：
// Gemini REST 用 responseSchema（OpenAPI 3.0 子集，大写 type + nullable 标记），
// 不是 Claude 那种 JSON Schema 联合类型 ["string","null"]，两份 schema 没法共用一份字面量。
//
// 用 REST fetch 而不是官方 SDK：和 Veryfi provider 的做法一致，避免为一个可能只是
// 过渡期用的 provider 再引入一个新依赖。
//
// ⚠️ 本文件的真实 API 调用路径未经实测——写它时环境里没有 GEMINI_API_KEY。
// 拿到 key 后用 scripts/verify-ocr.ts 打真实单据核对字段与成本（脚本会自动选中已配置的 provider）。
import type { OcrExtraction, OcrInput, OcrProvider } from "./ocr";
import { SYSTEM_PROMPT, toOcrExtraction } from "./ocr-claude";

// 默认 gemini-3.5-flash-lite：2026-08-22 用户明确要求「坚持用免费层，不用担心限制」，
// 从 gemini-3.6-flash（付费）换成这个——Google 官方把它列为 flash 系免费层型号
// （限流约 30 RPM / 1500 RPD，够单人处理单据用，超限报错即人工兜底，符合用户预期）。
// 之所以选 3.5 而不是同样测通的 gemini-3.1-flash-lite / gemini-flash-lite-latest：
// gemini-2.5-flash-lite 和 gemini-2.0-flash-lite 的 404 下线提示都指向 gemini-3.5-flash-lite
// 是当前官方在推的替代型号，而 latest 别名会随时间静默指向不同底层模型，版本号更稳定可控。
// 换模型前先跑 npm run verify:ocr 确认该账号下该型号真的能调通，不要只看 ListModels。
const DEFAULT_MODEL = "gemini-3.5-flash-lite";
const API_BASE = "https://generativelanguage.googleapis.com/v1beta/models";

/** Gemini structuredOutput 的 schema 格式：大写 type，用 nullable 而不是 type 联合表达可空。
 *  字段含义与 ocr-claude.ts 的 EXTRACTION_SCHEMA 完全对应，改字段时两处一起改。 */
const EXTRACTION_SCHEMA = {
  type: "OBJECT",
  required: [
    "vendorName", "invoiceNo", "txnDate", "dueDate", "currency",
    "subTotal", "taxAmount", "total",
    "supplierTaxNumber", "recipientName", "paymentTerms", "settlementHint",
    "lines", "confidence", "suggestedCategory",
  ],
  properties: {
    vendorName: { type: "STRING", nullable: true, description: "供应商（卖方）名称" },
    invoiceNo: { type: "STRING", nullable: true, description: "发票号 / 收据号" },
    txnDate: { type: "STRING", nullable: true, description: "开票日期 yyyy-mm-dd" },
    dueDate: { type: "STRING", nullable: true, description: "到期日 yyyy-mm-dd，已付单据通常没有" },
    currency: { type: "STRING", nullable: true, description: "ISO 货币代码，如 CAD / USD" },
    subTotal: { type: "STRING", nullable: true, description: "税前金额" },
    taxAmount: { type: "STRING", nullable: true, description: "税额合计（GST+PST 或 HST）" },
    total: { type: "STRING", nullable: true, description: "含税总额" },
    supplierTaxNumber: { type: "STRING", nullable: true, description: "供应商 GST/HST 登记号，如 123456789RT0001" },
    recipientName: { type: "STRING", nullable: true, description: "购方名称（Bill To）" },
    paymentTerms: { type: "STRING", nullable: true, description: "付款条款" },
    settlementHint: {
      type: "STRING",
      nullable: true,
      enum: ["paid", "unpaid"],
      description: "单据显示已付款则 paid；有账期/应付则 unpaid；判断不了给 null",
    },
    lines: {
      type: "ARRAY",
      description: "行项目。单据只有一个总额时给一行。",
      items: {
        type: "OBJECT",
        required: ["description", "amount"],
        properties: {
          description: { type: "STRING", description: "行项目描述，保留单据原文" },
          amount: { type: "STRING", description: "该行税前金额" },
        },
      },
    },
    confidence: {
      type: "OBJECT",
      required: ["vendorName", "invoiceNo", "txnDate", "total", "supplierTaxNumber"],
      properties: {
        vendorName: { type: "NUMBER" },
        invoiceNo: { type: "NUMBER" },
        txnDate: { type: "NUMBER" },
        total: { type: "NUMBER" },
        supplierTaxNumber: { type: "NUMBER" },
      },
    },
    suggestedCategory: {
      type: "STRING",
      nullable: true,
      description: "从候选科目名里选最贴切的一个；候选里没有合适的就给 null",
    },
  },
} as const;

type ExtractionPayload = Parameters<typeof toOcrExtraction>[0];

type GeminiResponse = {
  candidates?: {
    content?: { parts?: { text?: string }[] };
    finishReason?: string;
  }[];
  promptFeedback?: { blockReason?: string };
  usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number };
};

/** PDF/图片统一转 inlineData——Gemini 两种输入走同一个字段，不像 Claude 分 document/image 块。 */
function inlineDataFor(bytes: Uint8Array, mimeType: string): { mimeType: string; data: string } {
  const mt = mimeType === "image/jpg" ? "image/jpeg" : mimeType;
  return { mimeType: mt, data: Buffer.from(bytes).toString("base64") };
}

export class GeminiOcrProvider implements OcrProvider {
  readonly name = "gemini-ocr";
  private apiKey: string;
  private model: string;

  constructor(apiKey: string, model = process.env.GEMINI_OCR_MODEL ?? DEFAULT_MODEL) {
    this.apiKey = apiKey;
    this.model = model;
  }

  async extract(input: OcrInput): Promise<OcrExtraction> {
    const hint = input.categories?.length
      ? `\n\n该客户的会计科目表（suggestedCategory 只能从中选，或给 null）：\n${input.categories.map((c) => `· ${c}`).join("\n")}`
      : "";

    const res = await fetch(`${API_BASE}/${this.model}:generateContent`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": this.apiKey },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: SYSTEM_PROMPT }] },
        contents: [
          {
            role: "user",
            parts: [
              { inlineData: inlineDataFor(input.bytes, input.mimeType) },
              { text: `抽取这张单据的字段。文件名：${input.fileName}${hint}` },
            ],
          },
        ],
        generationConfig: {
          responseMimeType: "application/json",
          responseSchema: EXTRACTION_SCHEMA,
        },
      }),
    });

    if (!res.ok) {
      const body = await res.text().catch(() => "");
      throw new Error(`Gemini API 返回 ${res.status}：${body.slice(0, 300)}`);
    }

    const json = (await res.json()) as GeminiResponse;

    // 安全过滤可能直接拦在 prompt 层（没有 candidates），或拦在某个候选上（finishReason）。
    if (json.promptFeedback?.blockReason) {
      throw new Error(`Gemini 拒绝处理该单据（${json.promptFeedback.blockReason}），需人工识别`);
    }
    const candidate = json.candidates?.[0];
    const finishReason = candidate?.finishReason;
    if (finishReason && finishReason !== "STOP") {
      throw new Error(`Gemini 未正常完成抽取（finishReason=${finishReason}），需人工识别`);
    }
    const text = candidate?.content?.parts?.map((p) => p.text ?? "").join("");
    if (!text) throw new Error("Gemini 未返回文本内容");

    let payload: ExtractionPayload;
    try {
      payload = JSON.parse(text) as ExtractionPayload;
    } catch {
      throw new Error(`Gemini 返回的不是合法 JSON：${text.slice(0, 200)}`);
    }

    const usage = {
      input_tokens: json.usageMetadata?.promptTokenCount,
      output_tokens: json.usageMetadata?.candidatesTokenCount,
    };
    return toOcrExtraction(payload, { provider: "gemini", model: this.model, usage, payload }, input.categories);
  }
}

export function geminiOcrKeyFromEnv(): string | null {
  return process.env.GEMINI_API_KEY || null;
}
