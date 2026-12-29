# Easetax · 易账

![Easetax accounts payable review workflow](assets/readme/easetax-hero.svg)

> Move supplier documents through capture, review, and accounting entry.

Easetax is an accounts-payable workbench project for accountants handling documents for client businesses. The MVP scope centers on receiving invoices and receipts, extracting data, classifying line items, reviewing results, and entering approved records into QuickBooks Online.

## MVP workflow

**Receive → OCR → classify → review → enter in QuickBooks Online**

The repository includes product requirements, integration research, and implementation planning. Confirm the current project state in `docs/` before relying on a planned integration as available.

## 工程方法

我做复杂系统坚持架构先行：先定边界与契约，再用类型检查、单元测试和 CI 持续验证规则；每一步都可检查，最后由人审阅实际结果。
