export const SERVER_URL =
  import.meta.env.VITE_SERVER_URL || 'http://localhost:3001'

export const APP_NAME = 'Family Call'

export const MAX_USERNAME = 20

const turnUsername = import.meta.env.VITE_TURN_USERNAME
const turnCredential = import.meta.env.VITE_TURN_CREDENTIAL

export const ICE_SERVERS = [
  {
    urls: 'stun:stun.relay.metered.ca:80'
  },

  ...(turnUsername && turnCredential
    ? [
        {
          urls: 'turn:global.relay.metered.ca:80',
          username: turnUsername,
          credential: turnCredential
        },
        {
          urls: 'turn:global.relay.metered.ca:80?transport=tcp',
          username: turnUsername,
          credential: turnCredential
        },
        {
          urls: 'turn:global.relay.metered.ca:443',
          username: turnUsername,
          credential: turnCredential
        },
        {
          urls: 'turns:global.relay.metered.ca:443?transport=tcp',
          username: turnUsername,
          credential: turnCredential
        }
      ]
    : [])
]