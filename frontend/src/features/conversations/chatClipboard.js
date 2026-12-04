export async function copyImageToClipboard(source) {
  try {
    if (!navigator.clipboard?.write || typeof ClipboardItem === 'undefined' || !source?.naturalWidth) return false;
    const canvas = document.createElement('canvas');
    canvas.width = source.naturalWidth;
    canvas.height = source.naturalHeight;
    canvas.getContext('2d').drawImage(source, 0, 0);
    const bitmap = new Promise((resolve, reject) => {
      canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error('Image encoding failed')), 'image/png');
    });
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': bitmap })]);
    return true;
  } catch {
    return false;
  }
}
