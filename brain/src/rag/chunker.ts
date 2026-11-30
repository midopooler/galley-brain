// Splits the crew manuals into retrieval chunks: one chunk per `##` / `###` section.
// Each chunk is cited by file + heading, so sections are kept short on purpose (manuals/README.md).

export interface Chunk {
  /** Stable id: `<file>#<heading-slug>` */
  id: string
  file: string
  /** The document's `#` title, e.g. "Medical equipment (Aerolume AL-21, synthetic)" */
  docTitle: string
  heading: string
  /** Section body (markdown, disclaimer lines removed) */
  body: string
}

export const slug = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')

const isDisclaimer = (line: string) => /^>\s*(\*\*)?fictional/i.test(line.trim())

export function chunkMarkdown(file: string, markdown: string): Chunk[] {
  const chunks: Chunk[] = []
  let docTitle = file
  let heading: string | undefined
  let body: string[] = []
  const flush = () => {
    const text = body.join('\n').trim()
    if (heading && text) chunks.push({ id: `${file}#${slug(heading)}`, file, docTitle, heading, body: text })
    body = []
  }
  for (const line of markdown.split(/\r?\n/)) {
    const h1 = /^#\s+(.+)$/.exec(line)
    const h23 = /^#{2,3}\s+(.+)$/.exec(line)
    if (h1) {
      docTitle = h1[1].trim()
    } else if (h23) {
      flush()
      heading = h23[1].trim()
    } else if (heading && !isDisclaimer(line)) {
      body.push(line)
    }
  }
  flush()
  return chunks
}

/** Text that gets embedded and shown to the LLM: title context + heading + body. */
export function chunkText(c: Chunk): string {
  const doc = c.docTitle.replace(/\s*\(.*\)\s*$/, '')
  return `${doc} — ${c.heading}\n${c.body}`
}
