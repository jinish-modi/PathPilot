// Scheduler -> Lambda -> PathPilot API. The Lambda holds no database credentials: it calls the API's
// cron-guarded internal endpoint (POST $TARGET_PATH with x-cron-secret) and fails loudly on any non-2xx.
let cached;
// The shared secret lives in SSM (SecureString); the AWS SDK v3 ships with the Node Lambda runtime.
async function readSecret(name) {
  if (!name) return undefined;
  if (cached) return cached;
  const { SSMClient, GetParameterCommand } = require('@aws-sdk/client-ssm');
  const out = await new SSMClient({}).send(new GetParameterCommand({ Name: name, WithDecryption: true }));
  cached = out.Parameter?.Value;
  return cached;
}

exports.handler = async function handler(_event, _ctx, deps = {}) {
  const fetchFn = deps.fetch ?? fetch;
  const base = process.env.API_URL?.replace(/\/$/, '');
  const path = process.env.TARGET_PATH;
  const secret = process.env.CRON_SECRET ?? (await (deps.readSecret ?? readSecret)(process.env.CRON_SECRET_PARAM));
  if (!base || !path || !secret) throw new Error('API_URL, TARGET_PATH and a cron secret must be set');
  const res = await fetchFn(`${base}${path}`, { method: 'POST', headers: { 'x-cron-secret': secret }, signal: AbortSignal.timeout(14 * 60_000) });
  const body = await res.text();
  if (!res.ok) throw new Error(`${path} failed: ${res.status} ${body.slice(0, 200)}`);
  console.log(JSON.stringify({ path, status: res.status, body: body.slice(0, 500) }));
  return { status: res.status };
};
