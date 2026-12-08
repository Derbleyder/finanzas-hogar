// Lectura OCR en el propio celular (la imagen no se envía a ningún servidor).
export async function readImage(file: Blob, onProgress?: (p: number) => void): Promise<string> {
  const { createWorker } = await import('tesseract.js')
  const worker = await createWorker('spa', 1, {
    logger: m => { if (m.status === 'recognizing text' && onProgress) onProgress(m.progress) },
  })
  try {
    const { data } = await worker.recognize(file)
    return data.text
  } finally {
    await worker.terminate()
  }
}
