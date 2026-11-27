import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { Image } from "../models/image.model.js";
import { generateThumbnail, getImageDimensions } from "../utils/thumbnail.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const UPLOAD_DIR = path.join(__dirname, "../../uploads");
/**
 * TODO: Upload image
 *
 * 1. Check if file uploaded (if !req.file, return 400 "No file uploaded")
 * 2. Get file info from req.file (filename, originalname, mimetype, size)
 * 3. Get image dimensions using getImageDimensions(filepath)
 * 4. Generate thumbnail using generateThumbnail(filename)
 * 5. Extract optional fields from req.body (description, tags)
 *    - Parse tags: split by comma and trim each tag
 * 6. Save metadata to database (Image.create)
 * 7. Return 201 with image metadata
 */
export async function uploadImage(req, res, next) {
  try {
    if (!req.file) {
      return res.status(400).json({ error: { message: "No file uploaded" } });
    }
    const { filename, originalname, mimetype, size } = req.file;
    const { description, tags } = req.body;
    const imageDimensions = await getImageDimensions(req.file.path);
    const thumbnail = await generateThumbnail(filename);

    const splitTags = tags ? tags.split(",").map((tag) => tag.trim()) : [];
    const { width, height } = imageDimensions;
    const data = await Image.create({
      originalName: originalname,
      filename: filename,
      mimetype: mimetype,
      size: size,
      width: width,
      height: height,
      thumbnailFilename: thumbnail,
      description: description || "",
      tags: splitTags,
    });
    return res.status(201).json(data);
  } catch (error) {
    next(error);
  }
}

/**
 * TODO: List images with pagination and filtering
 *
 * 1. Extract query parameters:
 *    - page (default 1)
 *    - limit (default 10, max 50)
 *    - search (search in originalName and description)
 *    - mimetype (filter by mimetype)
 *    - sortBy (field to sort by, default 'uploadDate')
 *    - sortOrder (asc or desc, default 'desc')
 *
 * 2. Build MongoDB query:
 *    - Add text search if search parameter provided
 *    - Add mimetype filter if provided
 *
 * 3. Calculate pagination:
 *    - skip = (page - 1) * limit
 *    - total = await Image.countDocuments(query)
 *    - pages = Math.ceil(total / limit)
 *
 * 4. Fetch images with sorting and pagination:
 *    - Image.find(query).sort({[sortBy]: sortOrder === 'asc' ? 1 : -1}).skip(skip).limit(limit)
 *
 * 5. Calculate totalSize (sum of all image sizes)
 *
 * 6. Return 200 with:
 *    - data: images array
 *    - meta: { total, page, limit, pages, totalSize }
 */
export async function listImages(req, res, next) {
  try {
    const {
      page = 1,
      limit = 10,
      search,
      mimetype,
      sortBy = "uploadDate",
      sortOrder = "desc",
    } = req.query;

    const query = {};
    if (search) {
      query.$text = { $search: search };
    }

    if (mimetype) {
      query.mimetype = mimetype;
    }

    const total = await Image.countDocuments(query);

    const currentPage = Math.max(1, Number(page) || 1);
    const currentLimit = Math.min(50, Math.max(1, Number(limit) || 10));

    const pages = Math.ceil(total / currentLimit);
    const skip = (currentPage - 1) * currentLimit;
    const images = await Image.find(query)
      .sort({
        [sortBy]: sortOrder === "asc" ? 1 : -1,
      })
      .skip(skip)
      .limit(currentLimit);

    const totalSizeResult = await Image.aggregate([
      { $match: query },
      { $group: { _id: null, totalSize: { $sum: "$size" } } },
    ]);
    const totalSize = totalSizeResult[0]?.totalSize || 0;
    return res.status(200).json({
      data: images,
      meta: {
        total,
        page: currentPage,
        limit: currentLimit,
        pages,
        totalSize,
      },
    });
  } catch (error) {
    next(error);
  }
}

/**
 * TODO: Get image metadata by ID
 *
 * 1. Find image by req.params.id
 * 2. If not found: return 404 "Image not found"
 * 3. Return 200 with image metadata
 */
export async function getImage(req, res, next) {
  try {
    const id = req.params.id;

    const imageResult = await Image.findById(id);
    if (!imageResult) {
      return res.status(404).json({ error: { message: "Image not found" } });
    }

    return res.status(200).json(imageResult);
  } catch (error) {
    next(error);
  }
}

/**
 * TODO: Download original image
 *
 * 1. Find image by req.params.id
 * 2. If not found: return 404 "Image not found"
 * 3. Construct file path
 * 4. Check if file exists using fs.existsSync()
 * 5. If file missing: return 404 "File not found"
 * 6. Set headers:
 *    - Content-Type: image.mimetype
 *    - Content-Disposition: attachment; filename="originalName"
 * 7. Send file using res.sendFile(filepath)
 */
export async function downloadImage(req, res, next) {
  try {
    const id = req.params.id;
    const imageResult = await Image.findById(id);
    if (!imageResult) {
      return res.status(404).json({ error: { message: "Image not found" } });
    }

    const filepath = path.join(UPLOAD_DIR, imageResult.filename);
    if (!fs.existsSync(filepath)) {
      return res.status(404).json({ error: { message: "file not found" } });
    }

    res.setHeader("Content-Type", imageResult.mimetype);
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="${imageResult.originalName}"`,
    );
    return res.sendFile(filepath);
  } catch (error) {
    next(error);
  }
}

/**
 * TODO: Download thumbnail
 *
 * 1. Find image by req.params.id
 * 2. If not found: return 404 "Image not found"
 * 3. Construct thumbnail path
 * 4. Check if thumbnail exists
 * 5. If missing: return 404 "File not found"
 * 6. Set headers:
 *    - Content-Type: image/jpeg (thumbnails are always JPEG)
 * 7. Send file using res.sendFile(thumbnailPath)
 */
export async function downloadThumbnail(req, res, next) {
  try {
    const id = req.params.id;
    const imageResult = await Image.findById(id);
    if (!imageResult) {
      return res.status(404).json({ error: { message: "Image not found" } });
    }
    const thumbnailPath = path.join(
      UPLOAD_DIR,
      "thumbnails",
      imageResult.thumbnailFilename,
    );

    if (!fs.existsSync(thumbnailPath)) {
      return res.status(404).json({ error: { message: "file not found" } });
    }

    res.setHeader("Content-Type", "image/jpeg");
    return res.sendFile(thumbnailPath);
  } catch (error) {
    next(error);
  }
}

/**
 * TODO: Delete image
 *
 * 1. Find image by req.params.id
 * 2. If not found: return 404 "Image not found"
 * 3. Delete original file (use try-catch, ignore ENOENT errors)
 * 4. Delete thumbnail (use try-catch, ignore ENOENT errors)
 * 5. Delete metadata from database
 * 6. Return 204 (no content)
 */
export async function deleteImage(req, res, next) {
  try {
    const id = req.params.id;

    const existingImage = await Image.findById(id);

    if (!existingImage) {
      return res.status(404).json({ error: { message: "Image not found" } });
    }

    const filepath = path.join(UPLOAD_DIR, existingImage.filename);

    try {
      await fs.promises.unlink(filepath);
      console.log("Delete path:", filepath);
console.log("File exists before delete:", fs.existsSync(filepath));
    } catch (error) {
      if (error.code !== "ENOENT") {
        throw error;
      }
    }
    const thumbnailpath = path.join(
      UPLOAD_DIR,
      "thumbnails",
      existingImage.thumbnailFilename,
    );

    try {
      await fs.promises.unlink(thumbnailpath);
    } catch (error) {
      if (error.code !== "ENOENT") {
        throw error;
      }
    }
    await Image.findByIdAndDelete(id);
    return res.status(204).end();
  } catch (error) {
    next(error);
  }
}
