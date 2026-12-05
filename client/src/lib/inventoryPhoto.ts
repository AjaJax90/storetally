const MAX_SOURCE_SIZE = 50 * 1024 * 1024;
const MAX_COMPRESSED_SIZE = 4 * 1024 * 1024;
const MAX_EDGE = 2560;

export async function compressInventoryPhoto(file: File): Promise<File> {
  if (!file.type.startsWith("image/")) {
    throw new Error("Choose an image from the camera or gallery.");
  }
  if (file.size > MAX_SOURCE_SIZE) {
    throw new Error("Photo is too large, please try a smaller photo.");
  }

  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new Error("This photo format could not be opened. Try saving it as JPEG and upload again.");
  }

  try {
    const scale = Math.min(1, MAX_EDGE / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Could not prepare this photo. Please try again.");
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);

    for (const quality of [0.88, 0.82, 0.76, 0.7, 0.64, 0.58]) {
      const blob = await new Promise<Blob>((resolve, reject) => {
        canvas.toBlob(
          (result) => result ? resolve(result) : reject(new Error("Could not compress this photo. Please try again.")),
          "image/jpeg",
          quality,
        );
      });
      if (blob.size <= MAX_COMPRESSED_SIZE) {
        const name = file.name.replace(/\.[^.]+$/, "") || "inventory-photo";
        return new File([blob], `${name}.jpg`, { type: "image/jpeg", lastModified: file.lastModified });
      }
    }

    throw new Error("Photo is too large, please try a smaller photo.");
  } finally {
    bitmap.close();
  }
}
