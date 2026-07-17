const express = require('express')
const http = require('http')
const cors = require('cors')
const { Server } = require('socket.io')

const app = express()
const server = http.createServer(app)

const PORT = process.env.PORT || 3001

const FRONTEND_URL =
  process.env.FRONTEND_URL ||
  'http://localhost:5173'

const allowedOrigins = [
  FRONTEND_URL,
  'http://localhost:5173',
  'http://localhost:5174'
]

const corsOptions = {
  origin(origin, callback) {
    // Allow server-to-server requests and health checks.
    if (!origin) {
      callback(null, true)
      return
    }

    if (allowedOrigins.includes(origin)) {
      callback(null, true)
      return
    }

    console.warn('Blocked CORS origin:', origin)
    callback(new Error('Origin is not allowed by CORS.'))
  },
  methods: ['GET', 'POST'],
  credentials: true
}

app.use(cors(corsOptions))
app.use(express.json())

const io = new Server(server, {
  cors: corsOptions,
  transports: ['websocket', 'polling'],
  pingInterval: 25000,
  pingTimeout: 20000
})

// username -> socket.id
const users = new Map()

// socket.id -> username
const socketToUser = new Map()

// username -> partner username
const callPartners = new Map()

const getOnlineUsers = () => {
  return Array.from(users.keys())
}

const emitUsers = () => {
  io.emit('users', getOnlineUsers())
}

const clearCallPair = (userA, userB) => {
  if (userA) {
    callPartners.delete(userA)
  }

  if (userB) {
    callPartners.delete(userB)
  }
}

const notifyUser = (username, event, payload) => {
  if (!username) return false

  const targetSocketId = users.get(username)

  if (!targetSocketId) {
    return false
  }

  io.to(targetSocketId).emit(event, payload)
  return true
}

const endExistingCall = (
  username,
  reason = 'Call ended.'
) => {
  const partner = callPartners.get(username)

  if (!partner) return

  notifyUser(partner, 'call-ended', {
    from: username,
    reason
  })

  clearCallPair(username, partner)
}

io.on('connection', (socket) => {
  console.log('Socket connected:', socket.id)

  socket.on('login', (username) => {
    const cleanUsername =
      String(username || '').trim()

    if (!cleanUsername) {
      socket.emit(
        'login-error',
        'Please enter a valid name.'
      )
      return
    }

    if (cleanUsername.length > 20) {
      socket.emit(
        'login-error',
        'Name too long. Maximum 20 characters.'
      )
      return
    }

    if (users.has(cleanUsername)) {
      socket.emit(
        'login-error',
        'Name already in use.'
      )
      return
    }

    const existingUsername =
      socketToUser.get(socket.id)

    if (existingUsername) {
      users.delete(existingUsername)
      callPartners.delete(existingUsername)
    }

    users.set(cleanUsername, socket.id)
    socketToUser.set(socket.id, cleanUsername)

    socket.username = cleanUsername

    socket.emit('login-success', {
      username: cleanUsername
    })

    emitUsers()

    console.log(
      `${cleanUsername} logged in using ${socket.id}`
    )
  })

  socket.on('call-user', ({ to }) => {
    const caller = socket.username
    const receiver =
      String(to || '').trim()

    if (!caller || !receiver) {
      socket.emit('call-rejected', {
        reason: 'Invalid call request.'
      })
      return
    }

    if (caller === receiver) {
      socket.emit('call-rejected', {
        reason: 'You cannot call yourself.'
      })
      return
    }

    if (!users.has(receiver)) {
      socket.emit('call-rejected', {
        reason: `${receiver} is not online.`
      })
      return
    }

    if (callPartners.has(caller)) {
      socket.emit('call-rejected', {
        reason: 'You are already in a call.'
      })
      return
    }

    if (callPartners.has(receiver)) {
      socket.emit('call-rejected', {
        reason: `${receiver} is currently busy.`
      })
      return
    }

    callPartners.set(caller, receiver)
    callPartners.set(receiver, caller)

    notifyUser(receiver, 'incoming-call', {
      from: caller
    })

    console.log(
      `Incoming call: ${caller} -> ${receiver}`
    )
  })

  socket.on('accept-call', ({ to }) => {
    const receiver = socket.username
    const caller =
      String(to || '').trim()

    if (!receiver || !caller) return

    const expectedCaller =
      callPartners.get(receiver)

    if (expectedCaller !== caller) {
      socket.emit('call-ended', {
        reason: 'The call is no longer available.'
      })
      return
    }

    if (!users.has(caller)) {
      clearCallPair(receiver, caller)

      socket.emit('call-ended', {
        reason: 'The caller is no longer online.'
      })
      return
    }

    notifyUser(caller, 'call-accepted', {
      from: receiver
    })

    console.log(
      `${receiver} accepted call from ${caller}`
    )
  })

  socket.on('signal', ({ to, data }) => {
    const sender = socket.username
    const receiver =
      String(to || '').trim()

    if (!sender || !receiver || !data) {
      return
    }

    const expectedPartner =
      callPartners.get(sender)

    if (expectedPartner !== receiver) {
      console.warn(
        `Blocked unexpected signal: ${sender} -> ${receiver}`
      )
      return
    }

    notifyUser(receiver, 'signal', {
      from: sender,
      data
    })
  })

  socket.on('reject-call', ({ to }) => {
    const rejecter = socket.username
    const caller =
      String(to || '').trim()

    if (!rejecter || !caller) return

    clearCallPair(rejecter, caller)

    notifyUser(caller, 'call-rejected', {
      from: rejecter,
      reason: 'Call declined.'
    })

    console.log(
      `${rejecter} rejected call from ${caller}`
    )
  })

  socket.on('end-call', ({ to }) => {
    const ender = socket.username

    if (!ender) return

    const requestedReceiver =
      String(to || '').trim()

    const receiver =
      requestedReceiver ||
      callPartners.get(ender)

    if (receiver) {
      notifyUser(receiver, 'call-ended', {
        from: ender,
        reason: 'Call ended.'
      })
    }

    clearCallPair(ender, receiver)

    console.log(
      `${ender} ended call with ${receiver || 'unknown user'}`
    )
  })

  socket.on('disconnect', (reason) => {
    const username =
      socketToUser.get(socket.id)

    if (!username) {
      console.log(
        'Unknown socket disconnected:',
        socket.id,
        reason
      )
      return
    }

    endExistingCall(
      username,
      'The other user disconnected.'
    )

    users.delete(username)
    socketToUser.delete(socket.id)

    emitUsers()

    console.log(
      `${username} disconnected: ${reason}`
    )
  })
})

app.get('/', (req, res) => {
  res.json({
    ok: true,
    service: 'Family Call signaling server'
  })
})

app.get('/health', (req, res) => {
  res.json({
    ok: true,
    uptimeSeconds: Math.round(process.uptime()),
    onlineUsers: getOnlineUsers(),
    onlineCount: users.size,
    activeCalls: Math.floor(
      callPartners.size / 2
    ),
    timestamp: new Date().toISOString()
  })
})

server.listen(PORT, '0.0.0.0', () => {
  console.log(
    `Family Call server running on port ${PORT}`
  )
})