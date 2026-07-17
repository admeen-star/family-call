import { io } from 'socket.io-client'

const SERVER_URL =
  import.meta.env.VITE_SERVER_URL ||
  'http://localhost:3001'

const socket = io(SERVER_URL, {
  autoConnect: true,
  transports: ['websocket', 'polling'],
  reconnection: true,
  reconnectionAttempts: Infinity,
  reconnectionDelay: 1000,
  reconnectionDelayMax: 5000,
  timeout: 20000
})

socket.on('connect', () => {
  console.log(
    'Connected to Family Call server:',
    socket.id
  )
})

socket.on('connect_error', (error) => {
  console.error(
    'Family Call server connection failed:',
    error.message
  )
})

socket.on('disconnect', (reason) => {
  console.log(
    'Disconnected from Family Call server:',
    reason
  )
})

export default socket