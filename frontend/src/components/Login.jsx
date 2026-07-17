import { useState } from 'react'
import socket from '../hooks/useSocket'
import { MAX_USERNAME } from '../utils/constants'
import { cleanName, isValidName } from '../utils/helpers'
import '../styles/login.css'

function Login({ onLogin }) {
  const [name, setName] = useState('')
  const [error, setError] = useState('')
  const [isConnecting, setIsConnecting] = useState(false)

  const login = () => {
    const username = cleanName(name)

    if (!isValidName(username)) {
      setError('Please enter your name.')
      return
    }

    if (username.length > MAX_USERNAME) {
      setError(`Name cannot exceed ${MAX_USERNAME} characters.`)
      return
    }

    setError('')
    setIsConnecting(true)

    const handleSuccess = () => {
      cleanupListeners()
      setIsConnecting(false)
      onLogin(username)
    }

    const handleError = (message) => {
      cleanupListeners()
      setIsConnecting(false)
      setError(message || 'Unable to log in.')
      socket.disconnect()
    }

    const handleConnectError = () => {
      cleanupListeners()
      setIsConnecting(false)
      setError('Could not connect to the server.')
    }

    const cleanupListeners = () => {
      socket.off('login-success', handleSuccess)
      socket.off('login-error', handleError)
      socket.off('connect_error', handleConnectError)
    }

    socket.on('login-success', handleSuccess)
    socket.on('login-error', handleError)
    socket.on('connect_error', handleConnectError)

    if (!socket.connected) {
      socket.connect()
    }

    socket.emit('login', username)
  }

  return (
    <div className="login-page">
      <div className="login-card">
        <div className="login-icon">📞</div>

        <div className="login-heading">
          <h1>Family Call</h1>
          <p>Connect privately with your family and team.</p>
        </div>

        <div className="login-form">
          <label htmlFor="username">Your name</label>

          <input
            id="username"
            type="text"
            placeholder="Enter your name"
            value={name}
            maxLength={MAX_USERNAME}
            disabled={isConnecting}
            autoFocus
            onChange={(event) => {
              setName(event.target.value)
              setError('')
            }}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && !isConnecting) {
                login()
              }
            }}
          />

          {error && <p className="login-error">{error}</p>}

          <button
            type="button"
            onClick={login}
            disabled={isConnecting}
          >
            {isConnecting ? 'Connecting...' : 'Continue'}
          </button>
        </div>
      </div>
    </div>
  )
}

export default Login