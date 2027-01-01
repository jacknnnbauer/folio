import { createRequire } from 'node:module'
import { run as roundtrip } from './roundtrip-run.mjs'
import { run as portable } from './portable-run.mjs'
import { run as history } from './history.mjs'
import { run as ui } from './ui.mjs'
const { chromium } = createRequire('/')('playwright')
const browser = await chromium.launch({ env: { ...process.env, LC_ALL: 'C.UTF-8' } }) // keeps Chinese download names
const failed = (await Promise.all([history(), roundtrip(browser), portable(browser), ui(browser)])).reduce((a, b) => a + b)
await browser.close()
process.exit(failed ? 1 : 0)
