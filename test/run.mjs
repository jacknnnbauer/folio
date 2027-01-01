import { createRequire } from 'node:module'
import { run as roundtrip } from './roundtrip-run.mjs'
import { run as ui } from './ui.mjs'
const { chromium } = createRequire('/')('playwright')
const browser = await chromium.launch({ env: { ...process.env, LC_ALL: 'C.UTF-8' } }) // keeps Chinese download names
const [a, b] = await Promise.all([roundtrip(browser), ui(browser)])
const failed = a + b
await browser.close()
process.exit(failed ? 1 : 0)
