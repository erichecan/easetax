import { prisma } from "../src/lib/db";
import { decryptSecret } from "../src/lib/crypto";

const clientId = process.argv[2] ?? "client-build";

(async () => {
  const c = await prisma.client.findFirst({ where: { id: clientId } });
  if (!c?.qboRefreshToken || !c.qboRealmId) {
    console.error(`客户 ${clientId} 尚未连接 QBO`);
    process.exit(1);
  }
  console.log(`QBO_REFRESH_TOKEN="${decryptSecret(c.qboRefreshToken)}"`);
  console.log(`QBO_REALM_ID="${c.qboRealmId}"`);
  await prisma.$disconnect();
})();
