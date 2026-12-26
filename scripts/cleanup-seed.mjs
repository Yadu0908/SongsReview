/**
 * Removes Step 2 seed test files from the private Backblaze B2 bucket and
 * deletes seed-demo-* rows (cascading to versions) from LOCAL D1 only.
 * Never prints any .dev.vars values.
 */

import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { AwsClient } from 'aws4fetch'

const __dirname = fileURLToPath(new URL('.', import.meta.url))
const PROJECT_ROOT = resolve(__dirname, '..')
const DEV_VARS_PATH = join(PROJECT_ROOT, '.dev.vars')
const REQUIRED_KEYS = ['B2_ENDPOINT', 'B2_BUCKET', 'B2_KEY_ID', 'B2_APP_KEY']

const SEED_KEYS = ['seed/step2-demo-v1.wav', 'seed/step2-demo-cover.png']
const SEED_IDS = ['seed-demo-open', 'seed-demo-no-download', 'seed-demo-hidden']

function parseDevVars(content) {
  const vars = {}
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim()
    if (!line || line.startsWith('#')) {
      continue
    }
    const eqIndex = line.indexOf('=')
    if (eqIndex <= 0) {
      continue
    }
    const key = line.slice(0, eqIndex).trim()
    let value = line.slice(eqIndex + 1).trim()
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1)
    }
    vars[key] = value
  }
  return vars
}

function loadB2Config() {
  const raw = readFileSync(DEV_VARS_PATH, 'utf8')
  const parsed = parseDevVars(raw)
  for (const key of REQUIRED_KEYS) {
    if (!parsed[key] || parsed[key].trim().length === 0) {
      throw new Error(`Missing required setting in .dev.vars: ${key}`)
    }
  }
  const rawEndpoint = parsed.B2_ENDPOINT.trim().replace(/\/+$/, '')
  const endpoint = /^https?:\/\//i.test(rawEndpoint) ? rawEndpoint : `https://${rawEndpoint}`
  let region = 'us-east-1'
  try {
    const match = /^s3\.([a-z0-9-]+)\.backblazeb2\.com$/i.exec(new URL(endpoint).hostname)
    if (match?.[1]) {
      region = match[1]
    }
  } catch {
    // Keep default region.
  }
  return {
    endpoint,
    region,
    bucket: parsed.B2_BUCKET.trim(),
    keyId: parsed.B2_KEY_ID.trim(),
    appKey: parsed.B2_APP_KEY.trim(),
  }
}

async function deleteFromB2(client, config, key) {
  const encodedKey = key
    .split('/')
    .map((part) => encodeURIComponent(part))
    .join('/')
  const url = `${config.endpoint}/${encodeURIComponent(config.bucket)}/${encodedKey}`
  const response = await client.fetch(url, { method: 'DELETE' })
  if (!response.ok && response.status !== 204 && response.status !== 404) {
    throw new Error(`B2 delete failed for ${key} with HTTP ${response.status}`)
  }
  console.log(`Removed ${key} from B2 (status ${response.status})`)
}

async function main() {
  const config = loadB2Config()
  const client = new AwsClient({
    accessKeyId: config.keyId,
    secretAccessKey: config.appKey,
    service: 's3',
    region: config.region,
  })

  for (const key of SEED_KEYS) {
    await deleteFromB2(client, config, key)
  }

  const sql = SEED_IDS.map((id) => `DELETE FROM songs WHERE id = '${id}';`).join('\n')
  const tempDir = mkdtempSync(join(tmpdir(), 'srw-clean-'))
  const sqlPath = join(tempDir, 'cleanup.sql')
  try {
    writeFileSync(sqlPath, sql, 'utf8')
    execFileSync(
      join(PROJECT_ROOT, 'node_modules', '.bin', 'wrangler'),
      ['d1', 'execute', 'DB', '--local', '--file', sqlPath],
      { cwd: PROJECT_ROOT, stdio: 'inherit' },
    )
    console.log('Removed seed test songs from local D1.')
  } finally {
    rmSync(tempDir, { recursive: true, force: true })
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : 'Seed cleanup failed')
  process.exitCode = 1
})
