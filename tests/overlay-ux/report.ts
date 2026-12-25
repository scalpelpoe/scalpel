import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { stripVTControlCharacters } from 'node:util'
import type { FullConfig, Reporter, TestCase, TestResult } from '@playwright/test/reporter'

const escape = (s: string) =>
  s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;')

export default class OverlayReport implements Reporter {
  private directory = ''
  private sections: string[] = []
  private passed = 0
  private scans = 0
  private findings = 0

  onBegin(config: FullConfig) {
    this.directory = config.projects[0].outputDir
  }

  onTestEnd(test: TestCase, result: TestResult) {
    const ok = result.status === 'passed'
    if (ok) this.passed++
    const pictures: string[] = []
    const notes: string[] = []
    for (const entry of result.attachments) {
      if (entry.contentType === 'image/png') {
        if (ok && /-(expected|actual)\.png$/.test(entry.name)) continue
        const image = entry.body ?? (entry.path && readFileSync(entry.path))
        if (image)
          pictures.push(
            `<figure><figcaption>${escape(entry.name)}</figcaption><img loading="lazy" alt="${escape(entry.name)}" src="data:image/png;base64,${image.toString('base64')}"></figure>`,
          )
      } else if (entry.name.startsWith('Impeccable ') && entry.body) {
        const data = entry.body.toString()
        const findings: { name: string }[] = JSON.parse(data)
        this.scans++
        this.findings += findings.length
        const rules = [...new Set(findings.map((item) => item.name))]
        notes.push(
          `<details><summary>${escape(entry.name)} · ${findings.length} findings</summary><p>${escape(rules.join(' · '))}</p><pre>${escape(data)}</pre></details>`,
        )
      } else if (entry.contentType === 'text/plain' && entry.body) {
        notes.push(`<p>${escape(entry.body.toString())}</p>`)
      }
    }
    const errors = result.errors
      .map((e) => `<pre role="alert">${escape(stripVTControlCharacters(e.message ?? ''))}</pre>`)
      .join('')
    this.sections.push(
      `<section class="${ok ? 'ok' : 'failed'}"><h2><span>${result.status}</span>${escape(test.title)}</h2>${errors}<div class="screens">${pictures.join('')}</div>${notes.join('')}</section>`,
    )
  }

  onEnd() {
    const file = join(this.directory, 'index.html')
    mkdirSync(this.directory, { recursive: true })
    const scan = this.scans
      ? `Impeccable reported ${this.findings} findings across ${this.scans} scans. Expand a scan to review them.`
      : 'Impeccable did not run. Set IMPECCABLE_BIN to enable it.'
    writeFileSync(
      file,
      `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
    <title>Scalpel overlay tests</title><style>
    :root{color-scheme:dark;font:16px/1.5 "Segoe UI",system-ui,sans-serif;background:#12131b;color:#eeeae3}
    body{max-width:1340px;margin:3rem auto;padding:0 4%}h1{margin:0;font-size:2rem}h2{font-size:1.05rem;font-weight:600}
    span{display:inline-block;color:#91d6ad;min-width:5em;text-transform:capitalize}.failed span,[role=alert]{color:#ffabab}
    p,figcaption,summary{color:#ccc5b9}summary{cursor:pointer}section{border-top:1px solid #383943;padding:.4em 0 1em}
    .screens{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,32rem),1fr));gap:1rem}
    figure{margin:0;overflow:auto}figcaption{padding-bottom:.55rem}img{display:block;max-width:100%;cursor:zoom-in}
    img.full{max-width:none;cursor:zoom-out}details{margin-top:.8rem}pre{white-space:pre-wrap;overflow-wrap:anywhere;max-height:28em;overflow:auto}
    </style><main><h1>Scalpel overlay tests</h1><p>${this.passed} of ${this.sections.length} passed. ${scan}</p>
    <p>Simulated game windows. Select a capture to inspect it at its original size.</p>
    <label><input type="checkbox" id="filter"> Show failures only</label>
    ${this.sections.join('')}</main><script>
    document.querySelector('#filter').onchange=e=>document.querySelectorAll('.ok').forEach(s=>s.hidden=e.target.checked)
    for(const image of document.images){image.tabIndex=0;image.onclick=()=>image.classList.toggle('full');image.onkeydown=e=>{if(e.key==='Enter')image.click()}}
    </script></html>`,
    )
    process.stdout.write(`Overlay report ${file}\n${scan}\n`)
  }
}
