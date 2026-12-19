// Lectura OCR en el propio celular. Todo (motor e idioma) se sirve desde la misma app:
// la imagen nunca sale del teléfono.
export async function readImage(file: Blob, onProgress?: (p: number) => void): Promise<string> {
  const { createWorker } = await import('tesseract.js')
  const base = new URL(import.meta.env.BASE_URL + 'ocr/', location.href).href
  const worker = await createWorker('spa', 1, {
    workerPath: base + 'worker.min.js',
    corePath: base,
    langPath: base,
    workerBlobURL: false,
    logger: m => { if (m.status === 'recognizing text' && onProgress) onProgress(m.progress) },
  })
  try {
    const { data } = await worker.recognize(file)
    return data.text
  } finally {
    await worker.terminate()
  }
}

/** Desprendible en PDF: primero saca el texto del PDF (exacto y rápido); si es un PDF escaneado, lo dibuja y le hace OCR. */
export async function readPdf(file: Blob, onProgress?: (p: number) => void): Promise<string> {
  const pdfjs = await import('pdfjs-dist')
  const workerUrl = (await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default
  pdfjs.GlobalWorkerOptions.workerSrc = workerUrl
  const task = pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) })
  const doc = await task.promise
  try {
    const out: string[] = []
    for (let i = 1; i <= Math.min(doc.numPages, 3); i++) {
      const page = await doc.getPage(i)
      const tc = await page.getTextContent()
      // Agrupa por renglón (misma altura) para que "Salario básico ... 2.000.000" quede en una línea
      const rows = new Map<number, { x: number; s: string }[]>()
      for (const it of tc.items) {
        if (!('str' in it) || !it.str.trim()) continue
        const y = Math.round(it.transform[5] / 3) * 3
        rows.set(y, [...(rows.get(y) ?? []), { x: it.transform[4], s: it.str }])
      }
      ;[...rows.entries()].sort((a, b) => b[0] - a[0]).forEach(([, r]) => out.push(r.sort((a, b) => a.x - b.x).map(t => t.s).join(' ')))
    }
    const text = out.join('\n')
    if (text.replace(/\s/g, '').length > 30) { onProgress?.(1); return text }
    // PDF escaneado: dibujar la primera página y leerla con OCR
    const page = await doc.getPage(1)
    const vp = page.getViewport({ scale: 2 })
    const canvas = document.createElement('canvas'); canvas.width = vp.width; canvas.height = vp.height
    await page.render({ canvas, canvasContext: canvas.getContext('2d')!, viewport: vp }).promise
    const blob = await new Promise<Blob>((ok, ko) => canvas.toBlob(b => b ? ok(b) : ko(new Error('No pude dibujar el PDF')), 'image/png'))
    return readImage(blob, onProgress)
  } finally { await task.destroy() }
}
