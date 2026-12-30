import { v2 as cloudinary } from 'cloudinary'
import { Readable } from 'node:stream'
import { cloudinaryReady, config } from '../config.js'

let configured = false

function ensureConfig() {
  if (!cloudinaryReady()) throw new Error('Cloudinary keys are missing in .env')
  if (!configured) {
    cloudinary.config({
      cloud_name: config.cloudinary.cloudName,
      api_key: config.cloudinary.apiKey,
      api_secret: config.cloudinary.apiSecret,
    })
    configured = true
  }
}

export function resourceTypeFor(messageType, mimetype = '') {
  if (messageType === 'image' || messageType === 'sticker') return 'image'
  if (messageType === 'gif' && String(mimetype).startsWith('image/')) return 'image'
  if (messageType === 'video' || messageType === 'gif' || messageType === 'audio') return 'video'
  return 'raw'
}

export function uploadBuffer(buffer, { messageType, mimetype, fileName }) {
  ensureConfig()
  const resourceType = resourceTypeFor(messageType, mimetype)
  return new Promise((resolve, reject) => {
    const stream = cloudinary.uploader.upload_stream(
      {
        folder: 'whatsapp-daily-digest',
        resource_type: resourceType,
        type: 'authenticated',
        use_filename: Boolean(fileName),
        filename_override: fileName || undefined,
        unique_filename: true,
      },
      (error, result) => {
        if (error) reject(error)
        else resolve({ publicId: result.public_id, resourceType: result.resource_type || resourceType })
      },
    )
    Readable.from(buffer).pipe(stream)
  })
}

export function signedMediaUrl(publicId, resourceType) {
  if (!publicId || !cloudinaryReady()) return ''
  ensureConfig()
  return cloudinary.url(publicId, {
    sign_url: true,
    secure: true,
    type: 'authenticated',
    resource_type: resourceType || 'raw',
    expires_at: Math.floor(Date.now() / 1000) + 60 * 60,
  })
}

export function presentMessage(doc) {
  const message = typeof doc.toObject === 'function' ? doc.toObject() : { ...doc }
  if (message.mediaPublicId) {
    message.mediaUrl = signedMediaUrl(message.mediaPublicId, message.mediaResourceType)
  }
  return message
}
