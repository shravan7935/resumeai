import { Request, Response, NextFunction } from 'express';
import multer from 'multer';
import { getServerConfig } from '../config/env';
import { DOCX_MIME_TYPE, PDF_MIME_TYPE } from '../utils/fileValidation';

export const resumeUpload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: getServerConfig().maxResumeFileSizeBytes, // 5MB default limit
  },
  fileFilter: (_req, file, cb) => {
    const nameLower = file.originalname.toLowerCase();
    const mimeLower = (file.mimetype || '').toLowerCase();
    const isPdf = nameLower.endsWith('.pdf') || mimeLower === PDF_MIME_TYPE;
    const isDocx = nameLower.endsWith('.docx') || mimeLower === DOCX_MIME_TYPE;

    if (isPdf || isDocx) {
      cb(null, true);
    } else {
      cb(new Error('UNSUPPORTED_FORMAT'));
    }
  },
});

export function handleResumeUpload(req: Request, res: Response, next: NextFunction): void {
  const contentType = req.headers['content-type'] || '';
  if (contentType.includes('multipart/form-data')) {
    resumeUpload.single('resume')(req, res, (err: any) => {
      if (err) {
        if (err.code === 'LIMIT_FILE_SIZE') {
          return res.status(413).json({
            success: false,
            error: {
              code: 'FILE_TOO_LARGE',
              message: 'Resume file size exceeds the 5 MB limit.',
            },
          });
        }
        if (err.message === 'UNSUPPORTED_FORMAT') {
          return res.status(400).json({
            success: false,
            error: {
              code: 'UNSUPPORTED_FILE_FORMAT',
              message: 'Unsupported file format. Please upload a PDF or DOCX file.',
            },
          });
        }
        return res.status(400).json({
          success: false,
          error: {
            code: 'UPLOAD_ERROR',
            message: err.message || 'Error processing uploaded file.',
          },
        });
      }
      next();
    });
  } else {
    next();
  }
}
