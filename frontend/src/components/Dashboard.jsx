import { useEffect, useRef, useState } from 'react'
import SimplePeer from 'simple-peer'
import {
  FiLogOut,
  FiMic,
  FiMicOff,
  FiPhone,
  FiPhoneCall,
  FiPhoneOff,
  FiVolume2,
  FiVolumeX
} from 'react-icons/fi'
import Avatar from './Avatar'
import socket from '../hooks/useSocket'
import { ICE_SERVERS } from '../utils/constants'
import '../styles/dashboard.css'

function RemoteAudio({ audioRef }) {
  return (
    <audio
      ref={audioRef}
      autoPlay
      playsInline
      controls={false}
      style={{ display: 'none' }}
    />
  )
}

function Dashboard({ user, users, onLogout }) {
  const [callStatus, setCallStatus] = useState('idle')
  const [callPartner, setCallPartner] = useState('')
  const [incomingFrom, setIncomingFrom] = useState('')
  const [callMessage, setCallMessage] = useState('')
  const [isMuted, setIsMuted] = useState(false)

  const [localLevel, setLocalLevel] = useState(0)
  const [remoteLevel, setRemoteLevel] = useState(0)

  const [callDuration, setCallDuration] = useState(0)
  const [connectionQuality, setConnectionQuality] = useState('excellent')
  const [soundEnabled, setSoundEnabled] = useState(true)

  const peerRef = useRef(null)
  const localStreamRef = useRef(null)
  const remoteStreamRef = useRef(null)
  const remoteAudioRef = useRef(null)
  const pendingSignalsRef = useRef([])

  const callPartnerRef = useRef('')
  const incomingFromRef = useRef('')
  const callStatusRef = useRef('idle')
  const soundEnabledRef = useRef(true)

  const returnTimerRef = useRef(null)
  const callTimerRef = useRef(null)
  const qualityTimerRef = useRef(null)

  const audioContextRef = useRef(null)
  const localAnalyserRef = useRef(null)
  const remoteAnalyserRef = useRef(null)
  const localAudioSourceRef = useRef(null)
  const remoteAudioSourceRef = useRef(null)
  const animationFrameRef = useRef(null)

  useEffect(() => {
    callPartnerRef.current = callPartner
  }, [callPartner])

  useEffect(() => {
    incomingFromRef.current = incomingFrom
  }, [incomingFrom])

  useEffect(() => {
    callStatusRef.current = callStatus
  }, [callStatus])

  useEffect(() => {
    soundEnabledRef.current = soundEnabled
  }, [soundEnabled])

  useEffect(() => {
    if (callTimerRef.current) {
      window.clearInterval(callTimerRef.current)
      callTimerRef.current = null
    }

    if (callStatus === 'in-call') {
      callTimerRef.current = window.setInterval(() => {
        setCallDuration((current) => current + 1)
      }, 1000)
    } else {
      setCallDuration(0)
    }

    return () => {
      if (callTimerRef.current) {
        window.clearInterval(callTimerRef.current)
        callTimerRef.current = null
      }
    }
  }, [callStatus])

  useEffect(() => {
    if (
      remoteStreamRef.current &&
      remoteAudioRef.current &&
      (
        callStatus === 'connecting' ||
        callStatus === 'in-call'
      )
    ) {
      playRemoteAudio(remoteStreamRef.current)
    }
  }, [callStatus])

  useEffect(() => {
    const handleIncomingCall = ({ from }) => {
      if (!from) return

      if (callStatusRef.current !== 'idle') {
        socket.emit('reject-call', {
          to: from
        })
        return
      }

      pendingSignalsRef.current = []

      incomingFromRef.current = from
      callPartnerRef.current = from
      callStatusRef.current = 'incoming'

      setIncomingFrom(from)
      setCallPartner(from)
      setCallMessage('')
      setCallStatus('incoming')
    }

    const handleCallAccepted = async ({ from }) => {
      const partner = from || callPartnerRef.current

      if (!partner) return

      callPartnerRef.current = partner
      callStatusRef.current = 'connecting'

      setCallPartner(partner)
      setCallStatus('connecting')
      setCallMessage('')

      try {
        const stream = await getMicrophoneStream()

        const peer = createPeer({
          initiator: true,
          partner,
          stream
        })

        applyPendingSignals(peer)
      } catch (error) {
        handleMicrophoneError(error, partner)
      }
    }

    const handleSignal = ({ from, data }) => {
      if (!data) return

      console.log(
        user,
        'received signal from',
        from,
        data?.type || 'candidate'
      )

      if (!callPartnerRef.current && from) {
        callPartnerRef.current = from
        setCallPartner(from)
      }

      if (
        peerRef.current &&
        !peerRef.current.destroyed
      ) {
        try {
          peerRef.current.signal(data)
        } catch (error) {
          console.error(
            'Signal application failed:',
            error
          )
        }

        return
      }

      pendingSignalsRef.current.push({
        from,
        data
      })
    }

    const handleCallRejected = ({ reason }) => {
      cleanupPeer()

      callStatusRef.current = 'rejected'
      setCallMessage(reason || 'Call declined.')
      setCallStatus('rejected')

      scheduleReset(1600)
    }

    const handleCallEnded = ({ reason }) => {
      cleanupPeer()

      callStatusRef.current = 'ended'
      setCallMessage(reason || 'Call ended.')
      setCallStatus('ended')

      scheduleReset(1200)
    }

    socket.on('incoming-call', handleIncomingCall)
    socket.on('call-accepted', handleCallAccepted)
    socket.on('signal', handleSignal)
    socket.on('call-rejected', handleCallRejected)
    socket.on('call-ended', handleCallEnded)

    return () => {
      socket.off('incoming-call', handleIncomingCall)
      socket.off('call-accepted', handleCallAccepted)
      socket.off('signal', handleSignal)
      socket.off('call-rejected', handleCallRejected)
      socket.off('call-ended', handleCallEnded)

      if (returnTimerRef.current) {
        window.clearTimeout(returnTimerRef.current)
        returnTimerRef.current = null
      }

      if (callTimerRef.current) {
        window.clearInterval(callTimerRef.current)
        callTimerRef.current = null
      }

      stopConnectionQualityMonitor()
      destroyPeerOnly()
      stopAudioMeters()
      stopMicrophone()

      if (remoteAudioRef.current) {
        remoteAudioRef.current.pause()
        remoteAudioRef.current.srcObject = null
      }

      if (
        audioContextRef.current &&
        audioContextRef.current.state !== 'closed'
      ) {
        audioContextRef.current.close().catch(() => {})
      }

      audioContextRef.current = null
    }
  }, [])

  const getMicrophoneStream = async () => {
    const existingTrack =
      localStreamRef.current?.getAudioTracks?.()[0]

    if (
      localStreamRef.current &&
      existingTrack &&
      existingTrack.readyState === 'live'
    ) {
      existingTrack.enabled = true
      setIsMuted(false)

      return localStreamRef.current
    }

    if (localStreamRef.current) {
      localStreamRef.current
        .getTracks()
        .forEach((track) => track.stop())
    }

    const stream =
      await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true
        },
        video: false
      })

    stream.getAudioTracks().forEach((track) => {
      track.enabled = true
    })

    console.log(
      'Local audio tracks:',
      stream.getAudioTracks()
    )

    localStreamRef.current = stream
    setIsMuted(false)

    return stream
  }

  const playRemoteAudio = async (remoteStream) => {
    if (!remoteStream) return false

    const tryPlay = async () => {
      const audioElement = remoteAudioRef.current

      if (!audioElement) {
        return false
      }

      audioElement.srcObject = remoteStream
      audioElement.muted = !soundEnabledRef.current
      audioElement.volume = 1

      try {
        await audioElement.play()
        console.log('Remote audio is playing')
        return true
      } catch (error) {
        console.error(
          'Remote audio playback failed:',
          error
        )

        return false
      }
    }

    const played = await tryPlay()

    if (!played) {
      window.setTimeout(() => {
        tryPlay()
      }, 250)
    }

    return played
  }

  const calculateAudioLevel = (analyser) => {
    if (!analyser) return 0

    const samples = new Uint8Array(analyser.fftSize)
    analyser.getByteTimeDomainData(samples)

    let sumSquares = 0

    for (
      let index = 0;
      index < samples.length;
      index += 1
    ) {
      const normalized =
        (samples[index] - 128) / 128

      sumSquares += normalized * normalized
    }

    const rms = Math.sqrt(
      sumSquares / samples.length
    )

    return Math.min(
      100,
      Math.round(rms * 280)
    )
  }

  const stopAudioMeters = () => {
    if (animationFrameRef.current) {
      cancelAnimationFrame(
        animationFrameRef.current
      )

      animationFrameRef.current = null
    }

    try {
      localAudioSourceRef.current?.disconnect()
    } catch {
      // Already disconnected.
    }

    try {
      remoteAudioSourceRef.current?.disconnect()
    } catch {
      // Already disconnected.
    }

    localAudioSourceRef.current = null
    remoteAudioSourceRef.current = null
    localAnalyserRef.current = null
    remoteAnalyserRef.current = null

    setLocalLevel(0)
    setRemoteLevel(0)
  }

  const startAudioMeters = (
    localStream,
    remoteStream
  ) => {
    stopAudioMeters()

    const AudioContextClass =
      window.AudioContext ||
      window.webkitAudioContext

    if (!AudioContextClass) {
      console.warn(
        'AudioContext is not supported.'
      )
      return
    }

    if (
      !audioContextRef.current ||
      audioContextRef.current.state === 'closed'
    ) {
      audioContextRef.current =
        new AudioContextClass()
    }

    const audioContext =
      audioContextRef.current

    if (audioContext.state === 'suspended') {
      audioContext.resume().catch(console.error)
    }

    try {
      if (localStream) {
        const localAnalyser =
          audioContext.createAnalyser()

        localAnalyser.fftSize = 256
        localAnalyser.smoothingTimeConstant = 0.75

        const localSource =
          audioContext.createMediaStreamSource(
            localStream
          )

        localSource.connect(localAnalyser)

        localAudioSourceRef.current =
          localSource

        localAnalyserRef.current =
          localAnalyser
      }

      if (remoteStream) {
        const remoteAnalyser =
          audioContext.createAnalyser()

        remoteAnalyser.fftSize = 256
        remoteAnalyser.smoothingTimeConstant = 0.75

        const remoteSource =
          audioContext.createMediaStreamSource(
            remoteStream
          )

        remoteSource.connect(remoteAnalyser)

        remoteAudioSourceRef.current =
          remoteSource

        remoteAnalyserRef.current =
          remoteAnalyser
      }
    } catch (error) {
      console.error(
        'Could not create audio meters:',
        error
      )
      return
    }

    const updateMeters = () => {
      setLocalLevel(
        calculateAudioLevel(
          localAnalyserRef.current
        )
      )

      setRemoteLevel(
        calculateAudioLevel(
          remoteAnalyserRef.current
        )
      )

      animationFrameRef.current =
        requestAnimationFrame(updateMeters)
    }

    updateMeters()
  }

  const stopConnectionQualityMonitor = () => {
    if (qualityTimerRef.current) {
      window.clearInterval(
        qualityTimerRef.current
      )

      qualityTimerRef.current = null
    }
  }

  const startConnectionQualityMonitor = (peer) => {
    stopConnectionQualityMonitor()

    setConnectionQuality('excellent')

    qualityTimerRef.current =
      window.setInterval(async () => {
        if (
          !peer ||
          peer.destroyed ||
          !peer._pc
        ) {
          return
        }

        try {
          const stats =
            await peer._pc.getStats()

          let packetsReceived = 0
          let packetsLost = 0
          let jitter = 0
          let roundTripTime = 0

          stats.forEach((report) => {
            if (
              report.type === 'inbound-rtp' &&
              (
                report.kind === 'audio' ||
                report.mediaType === 'audio'
              )
            ) {
              packetsReceived +=
                report.packetsReceived || 0

              packetsLost +=
                Math.max(
                  0,
                  report.packetsLost || 0
                )

              jitter = Math.max(
                jitter,
                report.jitter || 0
              )
            }

            if (
              report.type === 'candidate-pair' &&
              (
                report.state === 'succeeded' ||
                report.nominated
              )
            ) {
              roundTripTime = Math.max(
                roundTripTime,
                report.currentRoundTripTime || 0
              )
            }

            if (
              report.type === 'remote-inbound-rtp' &&
              (
                report.kind === 'audio' ||
                report.mediaType === 'audio'
              )
            ) {
              roundTripTime = Math.max(
                roundTripTime,
                report.roundTripTime || 0
              )
            }
          })

          const totalPackets =
            packetsReceived + packetsLost

          const lossPercentage =
            totalPackets > 0
              ? (
                  packetsLost /
                  totalPackets
                ) * 100
              : 0

          if (
            lossPercentage < 1 &&
            jitter < 0.03 &&
            roundTripTime < 0.2
          ) {
            setConnectionQuality('excellent')
          } else if (
            lossPercentage < 3 &&
            jitter < 0.06 &&
            roundTripTime < 0.4
          ) {
            setConnectionQuality('good')
          } else if (
            lossPercentage < 7 &&
            jitter < 0.12 &&
            roundTripTime < 0.8
          ) {
            setConnectionQuality('fair')
          } else {
            setConnectionQuality('poor')
          }
        } catch (error) {
          console.error(
            'Quality check failed:',
            error
          )
        }
      }, 2000)
  }

  const getQualityLabel = () => {
    switch (connectionQuality) {
      case 'good':
        return 'Good connection'

      case 'fair':
        return 'Fair connection'

      case 'poor':
        return 'Poor connection'

      default:
        return 'Excellent connection'
    }
  }

  const formatCallDuration = (seconds) => {
    const hours = Math.floor(seconds / 3600)
    const minutes = Math.floor(
      (seconds % 3600) / 60
    )
    const remainingSeconds =
      seconds % 60

    if (hours > 0) {
      return [
        hours,
        minutes,
        remainingSeconds
      ]
        .map((value) =>
          String(value).padStart(2, '0')
        )
        .join(':')
    }

    return [
      minutes,
      remainingSeconds
    ]
      .map((value) =>
        String(value).padStart(2, '0')
      )
      .join(':')
  }

  const getSpeakingStatus = () => {
    const localSpeaking =
      localLevel >= 6 && !isMuted

    const remoteSpeaking =
      remoteLevel >= 6

    if (localSpeaking && remoteSpeaking) {
      return 'Both speaking'
    }

    if (localSpeaking) {
      return 'You are speaking'
    }

    if (remoteSpeaking) {
      return `${callPartner} is speaking`
    }

    return 'Listening'
  }

  const destroyPeerOnly = () => {
    if (!peerRef.current) return

    const peer = peerRef.current
    peerRef.current = null

    try {
      peer.removeAllListeners()

      if (!peer.destroyed) {
        peer.destroy()
      }
    } catch (error) {
      console.error(
        'Peer cleanup failed:',
        error
      )
    }
  }

  const createPeer = ({
    initiator,
    partner,
    stream
  }) => {
    destroyPeerOnly()

    const peer = new SimplePeer({
      initiator,
      trickle: false,
      stream,
      config: {
        iceServers: ICE_SERVERS,
        iceTransportPolicy: 'all'
      }
    })

    peerRef.current = peer

    peer.on('signal', (data) => {
      console.log(
        user,
        'sending signal to',
        partner,
        data?.type || 'candidate'
      )

      socket.emit('signal', {
        to: partner,
        from: user,
        data
      })
    })

    peer.on('stream', (remoteStream) => {
      console.log(
        'Remote audio stream received'
      )

      remoteStreamRef.current =
        remoteStream

      playRemoteAudio(remoteStream)

      startAudioMeters(
        localStreamRef.current,
        remoteStream
      )
    })

    peer.on(
      'iceStateChange',
      (
        iceConnectionState,
        iceGatheringState
      ) => {
        console.log(
          user,
          'ICE state:',
          iceConnectionState,
          'gathering:',
          iceGatheringState
        )
      }
    )

    peer.on('connect', () => {
      console.log(
        user,
        'PEER CONNECTED with',
        partner
      )

      callStatusRef.current = 'in-call'

      setCallStatus('in-call')
      setCallMessage('')
      setCallDuration(0)
      setSoundEnabled(true)

      soundEnabledRef.current = true

      startConnectionQualityMonitor(peer)

      if (
        remoteStreamRef.current &&
        localStreamRef.current
      ) {
        playRemoteAudio(
          remoteStreamRef.current
        )

        startAudioMeters(
          localStreamRef.current,
          remoteStreamRef.current
        )
      }
    })

    peer.on('error', (error) => {
      console.error(
        'WebRTC peer error:',
        error
      )

      socket.emit('end-call', {
        to: partner,
        from: user
      })

      destroyPeerOnly()
      stopAudioMeters()
      stopConnectionQualityMonitor()

      callStatusRef.current = 'ended'

      setCallMessage(
        'The call connection failed.'
      )
      setCallStatus('ended')

      scheduleReset(1800)
    })

    peer.on('close', () => {
      if (peerRef.current !== peer) {
        return
      }

      peerRef.current = null

      stopAudioMeters()
      stopConnectionQualityMonitor()

      callStatusRef.current = 'ended'

      setCallMessage('Call ended.')
      setCallStatus('ended')

      scheduleReset(1200)
    })

    return peer
  }

  const applyPendingSignals = (peer) => {
    const pending = [
      ...pendingSignalsRef.current
    ]

    pendingSignalsRef.current = []

    pending.forEach(({ data }) => {
      try {
        peer.signal(data)
      } catch (error) {
        console.error(
          'Pending signal failed:',
          error
        )
      }
    })
  }

  const handleMicrophoneError = (
    error,
    partner
  ) => {
    console.error(
      'Microphone error:',
      error
    )

    if (partner) {
      socket.emit('end-call', {
        to: partner,
        from: user
      })
    }

    cleanupPeer()

    if (error?.name === 'NotAllowedError') {
      setCallMessage(
        'Microphone permission was denied.'
      )
    } else if (
      error?.name === 'NotFoundError'
    ) {
      setCallMessage(
        'No microphone was found.'
      )
    } else {
      setCallMessage(
        'Could not access the microphone.'
      )
    }

    callStatusRef.current = 'ended'
    setCallStatus('ended')

    scheduleReset(2200)
  }

  const cleanupPeer = () => {
    stopConnectionQualityMonitor()
    destroyPeerOnly()
    stopAudioMeters()

    if (remoteAudioRef.current) {
      remoteAudioRef.current.pause()
      remoteAudioRef.current.srcObject = null
      remoteAudioRef.current.muted = false
    }

    remoteStreamRef.current = null
    pendingSignalsRef.current = []

    soundEnabledRef.current = true

    setCallDuration(0)
    setSoundEnabled(true)
    setConnectionQuality('excellent')
  }

  const stopMicrophone = () => {
    if (!localStreamRef.current) return

    localStreamRef.current
      .getTracks()
      .forEach((track) => track.stop())

    localStreamRef.current = null

    setIsMuted(false)
    setLocalLevel(0)
  }

  const resetCallState = () => {
    cleanupPeer()

    callPartnerRef.current = ''
    incomingFromRef.current = ''
    callStatusRef.current = 'idle'

    setCallStatus('idle')
    setCallPartner('')
    setIncomingFrom('')
    setCallMessage('')
    setIsMuted(false)
  }

  const scheduleReset = (delay) => {
    if (returnTimerRef.current) {
      window.clearTimeout(
        returnTimerRef.current
      )
    }

    returnTimerRef.current =
      window.setTimeout(() => {
        returnTimerRef.current = null
        resetCallState()
      }, delay)
  }

  const startCall = (member) => {
    if (
      !member ||
      callStatusRef.current !== 'idle'
    ) {
      return
    }

    pendingSignalsRef.current = []

    callPartnerRef.current = member
    callStatusRef.current = 'calling'

    setCallPartner(member)
    setCallMessage('')
    setCallStatus('calling')

    socket.emit('call-user', {
      to: member,
      from: user
    })
  }

  const acceptCall = async () => {
    const partner =
      incomingFromRef.current ||
      incomingFrom

    if (!partner) return

    callPartnerRef.current = partner
    callStatusRef.current = 'connecting'

    setCallPartner(partner)
    setCallStatus('connecting')
    setCallMessage('')

    try {
      const stream =
        await getMicrophoneStream()

      const peer = createPeer({
        initiator: false,
        partner,
        stream
      })

      applyPendingSignals(peer)

      socket.emit('accept-call', {
        to: partner
      })
    } catch (error) {
      handleMicrophoneError(
        error,
        partner
      )
    }
  }

  const rejectCall = () => {
    const partner =
      incomingFromRef.current ||
      incomingFrom

    if (partner) {
      socket.emit('reject-call', {
        to: partner
      })
    }

    resetCallState()
  }

  const endCall = () => {
    const partner =
      callPartnerRef.current ||
      incomingFromRef.current

    if (partner) {
      socket.emit('end-call', {
        to: partner,
        from: user
      })
    }

    resetCallState()
  }

  const toggleMute = () => {
    const audioTrack =
      localStreamRef.current
        ?.getAudioTracks?.()[0]

    if (!audioTrack) return

    audioTrack.enabled =
      !audioTrack.enabled

    setIsMuted(
      !audioTrack.enabled
    )
  }

  const toggleSound = async () => {
    const nextEnabled =
      !soundEnabledRef.current

    soundEnabledRef.current =
      nextEnabled

    setSoundEnabled(nextEnabled)

    const audioElement =
      remoteAudioRef.current

    if (audioElement) {
      audioElement.muted =
        !nextEnabled
    }

    if (
      nextEnabled &&
      remoteStreamRef.current
    ) {
      await playRemoteAudio(
        remoteStreamRef.current
      )
    }
  }

  const handleLogout = () => {
    const partner =
      callPartnerRef.current ||
      incomingFromRef.current

    if (partner) {
      socket.emit('end-call', {
        to: partner,
        from: user
      })
    }

    cleanupPeer()
    stopMicrophone()
    onLogout()
  }

  if (callStatus === 'incoming') {
    return (
      <div className="call-page">
        <RemoteAudio
          audioRef={remoteAudioRef}
        />

        <div className="call-panel">
          <p className="call-label">
            Incoming call
          </p>

          <Avatar
            name={incomingFrom}
            size={118}
          />

          <h1>{incomingFrom}</h1>

          <p className="call-subtitle">
            is calling you
          </p>

          <div className="call-pulse">
            <span />
            <span />
            <span />
          </div>

          <div className="call-action-row">
            <button
              type="button"
              className="round-call-button decline-call-button"
              onClick={rejectCall}
              title="Reject call"
            >
              <FiPhoneOff />
            </button>

            <button
              type="button"
              className="round-call-button accept-call-button"
              onClick={acceptCall}
              title="Accept call"
            >
              <FiPhoneCall />
            </button>
          </div>
        </div>
      </div>
    )
  }

  if (
    callStatus === 'calling' ||
    callStatus === 'connecting'
  ) {
    return (
      <div className="call-page">
        <RemoteAudio
          audioRef={remoteAudioRef}
        />

        <div className="call-panel">
          <p className="call-label">
            {callStatus === 'calling'
              ? 'Calling...'
              : 'Connecting...'}
          </p>

          <Avatar
            name={callPartner}
            size={118}
          />

          <h1>{callPartner}</h1>

          <p className="call-subtitle">
            {callStatus === 'calling'
              ? 'Waiting for an answer'
              : 'Connecting microphones'}
          </p>

          <div className="call-pulse">
            <span />
            <span />
            <span />
          </div>

          <button
            type="button"
            className="round-call-button decline-call-button"
            onClick={endCall}
            title="End call"
          >
            <FiPhoneOff />
          </button>
        </div>
      </div>
    )
  }

  if (callStatus === 'in-call') {
    const localSpeaking =
      localLevel >= 6 && !isMuted

    const remoteSpeaking =
      remoteLevel >= 6

    return (
      <div className="call-page">
        <RemoteAudio
          audioRef={remoteAudioRef}
        />

        <div className="call-panel premium-call-panel">
          <div
            className={`connection-badge connection-${connectionQuality}`}
          >
            <span className="connection-dot" />
            {getQualityLabel()}
          </div>

          <div
            className={[
              'speaking-avatar',
              localSpeaking
                ? 'local-speaking'
                : '',
              remoteSpeaking
                ? 'remote-speaking'
                : ''
            ]
              .filter(Boolean)
              .join(' ')}
          >
            <span className="avatar-ring avatar-ring-local" />
            <span className="avatar-ring avatar-ring-remote" />

            <Avatar
              name={callPartner}
              size={118}
            />
          </div>

          <h1>{callPartner}</h1>

          <p className="call-duration">
            {formatCallDuration(callDuration)}
          </p>

          <p className="speaking-status">
            {getSpeakingStatus()}
          </p>

          <div className="premium-audio-meters">
            <div className="premium-audio-meter">
              <div className="premium-meter-heading">
                <span className="meter-person">
                  <FiMic />
                  You
                </span>

                <span
                  className={`meter-state ${
                    localSpeaking
                      ? 'active'
                      : ''
                  }`}
                >
                  {isMuted
                    ? 'Muted'
                    : localSpeaking
                      ? 'Speaking'
                      : 'Ready'}
                </span>
              </div>

              <div className="premium-meter-track">
                <div
                  className="premium-meter-fill local"
                  style={{
                    transform: `scaleX(${
                      Math.max(
                        localLevel,
                        1
                      ) / 100
                    })`
                  }}
                />
              </div>
            </div>

            <div className="premium-audio-meter">
              <div className="premium-meter-heading">
                <span className="meter-person">
                  <FiVolume2 />
                  {callPartner}
                </span>

                <span
                  className={`meter-state ${
                    remoteSpeaking
                      ? 'active'
                      : ''
                  }`}
                >
                  {remoteSpeaking
                    ? 'Speaking'
                    : 'Listening'}
                </span>
              </div>

              <div className="premium-meter-track">
                <div
                  className="premium-meter-fill remote"
                  style={{
                    transform: `scaleX(${
                      Math.max(
                        remoteLevel,
                        1
                      ) / 100
                    })`
                  }}
                />
              </div>
            </div>
          </div>

          <div className="premium-call-actions">
            <div className="call-control-item">
              <button
                type="button"
                className={`round-call-button mute-call-button ${
                  isMuted ? 'muted' : ''
                }`}
                onClick={toggleMute}
                title={
                  isMuted
                    ? 'Unmute'
                    : 'Mute'
                }
              >
                {isMuted
                  ? <FiMicOff />
                  : <FiMic />}
              </button>

              <span>
                {isMuted
                  ? 'Unmute'
                  : 'Mute'}
              </span>
            </div>

            <div className="call-control-item">
              <button
                type="button"
                className={`round-call-button sound-call-button ${
                  !soundEnabled
                    ? 'sound-off'
                    : ''
                }`}
                onClick={toggleSound}
                title={
                  soundEnabled
                    ? 'Turn sound off'
                    : 'Turn sound on'
                }
              >
                {soundEnabled
                  ? <FiVolume2 />
                  : <FiVolumeX />}
              </button>

              <span>
                {soundEnabled
                  ? 'Sound'
                  : 'Sound off'}
              </span>
            </div>

            <div className="call-control-item">
              <button
                type="button"
                className="round-call-button decline-call-button"
                onClick={endCall}
                title="End call"
              >
                <FiPhoneOff />
              </button>

              <span>End</span>
            </div>
          </div>
        </div>
      </div>
    )
  }

  if (
    callStatus === 'rejected' ||
    callStatus === 'ended'
  ) {
    return (
      <div className="call-page">
        <RemoteAudio
          audioRef={remoteAudioRef}
        />

        <div className="call-panel call-message-panel">
          <div className="call-message-icon">
            <FiPhoneOff />
          </div>

          <h1>{callMessage}</h1>

          <p className="call-subtitle">
            Returning to the dashboard...
          </p>
        </div>
      </div>
    )
  }

  return (
    <div className="dashboard-page">
      <main className="dashboard-shell">
        <header className="dashboard-header">
          <div className="current-user">
            <Avatar
              name={user}
              size={52}
            />

            <div>
              <p className="welcome-label">
                Welcome back
              </p>

              <h1>{user}</h1>
            </div>
          </div>

          <button
            type="button"
            className="logout-button"
            onClick={handleLogout}
            title="Log out"
          >
            <FiLogOut />
          </button>
        </header>

        <section className="members-section">
          <div className="section-heading">
            <div>
              <h2>Online members</h2>

              <p>
                Select someone to start a call.
              </p>
            </div>

            <span className="online-total">
              {users.length} online
            </span>
          </div>

          {users.length === 0 ? (
            <div className="empty-members">
              <div className="empty-members-icon">
                👥
              </div>

              <h3>
                No one else is online
              </h3>

              <p>
                Open the app in another browser
                and log in with a different name.
              </p>
            </div>
          ) : (
            <div className="members-list">
              {users.map((member) => (
                <article
                  className="member-card"
                  key={member}
                >
                  <div className="member-details">
                    <div className="avatar-wrapper">
                      <Avatar
                        name={member}
                        size={50}
                      />

                      <span className="online-dot" />
                    </div>

                    <div>
                      <h3>{member}</h3>
                      <p>Available</p>
                    </div>
                  </div>

                  <button
                    type="button"
                    className="call-button"
                    title={`Call ${member}`}
                    onClick={() =>
                      startCall(member)
                    }
                  >
                    <FiPhone />
                  </button>
                </article>
              ))}
            </div>
          )}
        </section>
      </main>
    </div>
  )
}

export default Dashboard