// Browser helpers for files: download, read, data-URL conversion and image size. Kept apart from export.js,
// which stays pure so it can be tested in Node.

export function download(filename, content, type) {
  const blob = content instanceof Blob ? content : new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// Hands a file to the user. On a phone the share sheet lets them pick where it goes (Files, AirDrop, mail);
// elsewhere it is a normal download. Returns false if the user closed the share sheet without choosing.
export async function saveFile(filename, content, type) {
  const file = new File([content], filename, { type });
  if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file] });
      return true;
    } catch (err) {
      if (err?.name === 'AbortError') return false;
      // refused, e.g. because preparing the file took too long after the tap: download it instead
    }
  }
  download(filename, content, type);
  return true;
}

export function blobToDataUrl(blob) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result);
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });
}

export async function dataUrlToBlob(url) {
  return (await fetch(url)).blob();
}

const MAX_IMAGE_SIDE = 2600; // sharp at 3× zoom on a phone; a camera photo is larger and only makes backups slow

// Checks that the browser can show the image, and scales it down if it is very large.
// Returns { blob, aspect } with aspect = height / width, or null if it cannot be shown (e.g. HEIC outside Safari).
export async function prepareImage(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const { naturalWidth: w, naturalHeight: hh } = img;
    if (!w || !hh) return null;
    const aspect = hh / w;
    const scale = MAX_IMAGE_SIDE / Math.max(w, hh);
    if (scale >= 1 || file.type === 'image/svg+xml') return { blob: file, aspect };
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(w * scale);
    canvas.height = Math.round(hh * scale);
    canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
    const type = file.type === 'image/jpeg' ? 'image/jpeg' : 'image/png'; // PNG keeps thin lines and transparency
    const small = await new Promise((resolve) => { canvas.toBlob(resolve, type, 0.9); });
    return { blob: small && small.size < file.size ? small : file, aspect };
  } catch {
    return null;
  } finally {
    URL.revokeObjectURL(url);
  }
}
