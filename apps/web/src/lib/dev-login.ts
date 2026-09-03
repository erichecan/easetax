// 开发/演示用的一键登录凭据。**默认只在非生产环境提供**：
// 生产下 devLoginAccounts() 默认返回空数组，按钮不渲染，凭据也不会进前端包
// （这个函数只在 server component 里调用，结果作为 props 下发）。
export type DevAccount = {
  label: string;
  email: string;
  password: string;
};

export function devLoginEnabled(): boolean {
  if (process.env.NODE_ENV === "production") {
    // 生产默认关闭：客户演示需要时手动设 ENABLE_DEV_LOGIN_IN_PROD=1 开启，
    // 用完记得关掉——按钮和演示密码会暴露在公网登录页上。
    return process.env.ENABLE_DEV_LOGIN_IN_PROD === "1";
  }
  // 逃生开关：本地也想关掉演示登录时设 DISABLE_DEV_LOGIN=1
  return process.env.DISABLE_DEV_LOGIN !== "1";
}

export function devLoginAccounts(): DevAccount[] {
  if (!devLoginEnabled()) return [];
  const email = process.env.DEV_LOGIN_EMAIL ?? "demo@easetax.ca";
  // 生产不允许落到硬编码默认密码——那个值是公开仓库里能读到的。
  // 没显式配 DEV_LOGIN_PASSWORD 就不渲染按钮，而不是用一个猜得到的密码顶上。
  const password =
    process.env.DEV_LOGIN_PASSWORD ?? (process.env.NODE_ENV === "production" ? undefined : "easetax-demo");
  if (!password) return [];
  return [{ label: "会计师（演示账号）", email, password }];
}
