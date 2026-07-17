import { useEffect, useState } from 'react'
import Login from './components/Login'
import Dashboard from './components/Dashboard'
import socket from './hooks/useSocket'
import './App.css'

function App() {
  const [user, setUser] = useState(null)
  const [users, setUsers] = useState([])

  useEffect(() => {
    const handleUsers = (onlineUsers) => {
      setUsers(
        Array.isArray(onlineUsers)
          ? onlineUsers
          : []
      )
    }

    socket.on('users', handleUsers)

    if (!socket.connected) {
      socket.connect()
    }

    return () => {
      socket.off('users', handleUsers)
    }
  }, [])

  const handleLogin = (username) => {
    setUser(username)
  }

  const handleLogout = () => {
    setUser(null)
    setUsers([])
  }

  if (!user) {
    return (
      <Login
        onLogin={handleLogin}
      />
    )
  }

  return (
    <Dashboard
      user={user}
      users={users.filter(
        (name) => name !== user
      )}
      onLogout={handleLogout}
    />
  )
}

export default App