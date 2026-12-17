import { v2 as cloudinary, type UploadApiResponse } from "cloudinary";
import { getRequiredEnv } from "./variables";

let configured = false;

const ensureCloudinaryConfigured = () => {
  if (!configured) {
    cloudinary.config({
      cloud_name: getRequiredEnv("CLOUDINARY_CLOUD_NAME"),
      api_key: getRequiredEnv("CLOUDINARY_API_KEY"),
      api_secret: getRequiredEnv("CLOUDINARY_API_SECRET"),
    });
    configured = true;
  }
};

export const persistImageInCloud = async (
  key: string,
  image: Buffer
): Promise<string> => {
  ensureCloudinaryConfigured();
  console.log("Uploading image to Cloudinary", { key, bytes: image.length });

  const uploadResult = await new Promise<UploadApiResponse>(
    (resolve, reject) => {
      const stream = cloudinary.uploader.upload_stream(
        { public_id: key, folder: "meals", overwrite: true },
        (error, result) =>
          result ? resolve(result) : reject(error ?? new Error("Upload failed"))
      );
      stream.end(image);
    }
  );

  return uploadResult.secure_url || uploadResult.url;
};

/**
 * Fallback lookup against Cloudinary's search API. Only used during generation
 * to backfill images uploaded before Postgres tracking was introduced.
 */
export const findImageUrlInCloudinary = async (
  key: string
): Promise<string | null> => {
  ensureCloudinaryConfigured();

  const existsSearch = await cloudinary.search
    .expression(`public_id:meals/${key}`)
    .execute();

  return existsSearch?.resources?.[0]?.secure_url || null;
};
