const multer = require('multer');
const { CloudinaryStorage } = require('multer-storage-cloudinary');
const { cloudinary, isConfigured } = require('../config/cloudinary');
const ApiError = require('../utils/ApiError');

function makeUpload(folder) {
  const storage = new CloudinaryStorage({
    cloudinary,
    params: {
      folder,
      allowed_formats: ['jpg', 'jpeg', 'png', 'gif', 'webp'],
      resource_type: 'image',
    },
  });

  const upload = multer({
    storage,
    limits: { fileSize: 5 * 1024 * 1024 },
    fileFilter(req, file, cb) {
      if (file.mimetype && file.mimetype.startsWith('image/')) {
        cb(null, true);
        return;
      }
      cb(new Error('Only image files are allowed'));
    },
  });

  return function imageUpload(field) {
    return function handle(req, res, next) {
      const contentType = req.headers['content-type'] || '';
      if (contentType.includes('multipart/form-data') && !isConfigured()) {
        next(ApiError.internal('Image upload is not configured'));
        return;
      }
      upload.single(field)(req, res, (err) => {
        if (!err) {
          next();
          return;
        }
        if (err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE') {
          next(ApiError.badRequest('Image must be 5MB or smaller'));
          return;
        }
        next(ApiError.badRequest(err.message || 'Image upload failed'));
      });
    };
  };
}

module.exports = {
  categoryImage: makeUpload('srkvibes/categories')('image'),
  productImage: makeUpload('srkvibes/products')('image'),
  paymentQr: makeUpload('srkvibes/payments')('qr'),
  settingsImage: makeUpload('srkvibes/settings')('image'),
  branchLogo: makeUpload('srkvibes/branches')('logo'),
  portfolioImage: makeUpload('srkvibes/portfolio')('image'),
  customSample: makeUpload('srkvibes/custom')('image'),
};
