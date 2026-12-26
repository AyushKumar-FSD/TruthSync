import { getDocument, GlobalWorkerOptions } from 'pdfjs-dist'
import worker from 'pdfjs-dist/build/pdf.worker.min.mjs?url'

GlobalWorkerOptions.workerSrc = worker

// Public sessions send reviewed text to the API. Raw PDFs stay in the browser.
export async function readPdf(file: File) {
  const data = new Uint8Array(await file.arrayBuffer())
  if (!new TextDecoder().decode(data.subarray(0, 1024)).includes('%PDF-'))
    throw Error('Choose a valid PDF.')
  const job = getDocument({ data, useWasm: false })
  try {
    const pdf = await job.promise.catch(() => {
      throw Error('Cannot open this PDF. Use an unlocked text PDF or paste the text.')
    })
    if (pdf.numPages > 10) throw Error('Use a PDF of up to 10 pages.')
    const pages: string[] = []
    for (let i = 1; i <= pdf.numPages; i++) {
      const page = await pdf.getPage(i)
      const { items } = await page.getTextContent()
      const text = items
        .map((item) => ('str' in item ? item.str : ''))
        .join(' ')
        .replace(/\s+/g, ' ')
        .trim()
      if (!text) throw Error('A page has no readable text. Paste the text or use local OCR.')
      pages.push(text)
    }
    return pages.join('\n')
  } finally {
    await job.destroy()
  }
}
