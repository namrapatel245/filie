import express from "express";
import mongoose from "mongoose";
import cors from "cors";
import multer from "multer";
import { GridFSBucket } from "mongodb";

const app = express();
app.use(cors());

// ✅ MongoDB Atlas connection
const mongoURI =
  "mongodb+srv://namrapatel008:namra008@cluster0.vhxmtlp.mongodb.net/filesDB?retryWrites=true&w=majority";

const conn = mongoose.createConnection(mongoURI, {
  useNewUrlParser: true,
  useUnifiedTopology: true,
});

// ✅ Init GridFS
let gridfsBucket;
conn.once("open", async () => {
  gridfsBucket = new GridFSBucket(conn.db, { bucketName: "uploads" });
  console.log("✅ MongoDB connected and GridFS initialized");

  // ✅ Create TTL index on the default `uploadDate` (root field)
  await conn.db
    .collection("uploads.files")
    .createIndex({ uploadDate: 1 }, { expireAfterSeconds: 3600 });
});

// ✅ Multer in-memory storage
const storage = multer.memoryStorage();
const upload = multer({ storage });

// ✅ Helper to get correct base URL (Render or local)
const getBaseUrl = (req) =>
  process.env.RENDER_EXTERNAL_URL || `http://${req.get("host")}`;

// ✅ Upload route
app.post("/upload", upload.single("file"), (req, res) => {
  if (!req.file) return res.status(400).send("No file uploaded.");

  const filename = `${Date.now()}-${req.file.originalname}`;
  const uploadStream = gridfsBucket.openUploadStream(filename);

  uploadStream.end(req.file.buffer);

  uploadStream.on("finish", () => {
    const baseUrl = getBaseUrl(req);
    res.json({
      fileId: uploadStream.id,
      fileName: filename,
      fileUrl: `${baseUrl}/files/${filename}`, // ✅ dynamic URL
    });
  });

  uploadStream.on("error", (err) => {
    res.status(500).send(err.message);
  });
});

// ✅ List all files
app.get("/files", async (req, res) => {
  try {
    const files = await conn.db.collection("uploads.files").find().toArray();
    if (!files || files.length === 0) return res.json([]);

    const baseUrl = getBaseUrl(req);
    const fileList = files.map((file) => ({
      fileId: file._id,
      fileName: file.filename,
      length: file.length,
      uploadDate: file.uploadDate,
      fileUrl: `${baseUrl}/files/${file.filename}`,
    }));

    res.json(fileList);
  } catch (err) {
    res.status(500).send(err.message);
  }
});

// ✅ Download route
app.get("/files/:filename", async (req, res) => {
  try {
    const files = await gridfsBucket
      .find({ filename: req.params.filename })
      .toArray();
    if (!files || files.length === 0) {
      return res.status(404).send("File not found or expired");
    }

    res.set("Content-Type", files[0].contentType || "application/octet-stream");
    gridfsBucket.openDownloadStreamByName(req.params.filename).pipe(res);
  } catch (err) {
    res.status(500).send(err.message);
  }
});

// ✅ Delete route (manual delete if needed)
app.delete("/files/:id", async (req, res) => {
  try {
    await gridfsBucket.delete(new mongoose.Types.ObjectId(req.params.id));
    res.send("File deleted successfully");
  } catch (err) {
    res.status(500).send(err.message);
  }
});

// ✅ Start server
const PORT = process.env.PORT || 5000;
app.listen(PORT, () => {
  console.log(`🚀 Server running on port ${PORT}`);
});
