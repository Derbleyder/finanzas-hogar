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
