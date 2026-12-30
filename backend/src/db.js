import mongoose from 'mongoose'
import { config } from './config.js'

export const dbState = {
  status: 'idle',
  error: '',
}

mongoose.connection.on('disconnected', () => {
  dbState.status = 'disconnected'
  dbState.error = 'MongoDB connection was lost.'
})
mongoose.connection.on('connected', () => {
  dbState.status = 'connected'
  dbState.error = ''
})

export async function connectDb() {
  if (!config.mongoUri) {
    dbState.status = 'missing'
    dbState.error = 'Set MONGODB_URI in the .env file.'
    console.warn(dbState.error)
    return
  }
  try {
    await mongoose.connect(config.mongoUri)
    dbState.status = 'connected'
    dbState.error = ''
    console.log('MongoDB connected')
  } catch (error) {
    dbState.status = 'error'
    dbState.error = error.message
    console.error('MongoDB connection failed:', error.message)
  }
}

export function mongoReady() {
  return mongoose.connection.readyState === 1
}
