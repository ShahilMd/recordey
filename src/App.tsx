import { useEffect, useRef, useState } from 'react'
import './App.css'
import { ScreenCaptureManager } from './core/capture/screen/screen-capture.manager'
import type { CameraHealth, CaptureState } from './core/capture/capture.types'
import { ScreenPreview } from './components/screen-preview';
import { CameraCaptureManager } from './core/capture/camera/camera-capture.manager';
import { CameraPreview } from './components/camera-preview';


function App() {
  
  // Creating state variable to store state locally 
  const [captureState, setCaptureState] = useState<CaptureState>("idle");

   const [cameraState, setCameraState] = useState<CaptureState>("idle");

  // Creating a strem state where we add the captured stream
  const [stream, setStream] = useState<MediaStream | null>(null)

  const [error, setError] = useState<string | null>(null)

  const [cameraError, setCameraError] = useState<string | null>(null)
  // create a cpature refrance using useRef with lazy initilization so that it will not re render on every reloads , only run on first render 
  const [cameraHealth, setCameraHealth] = useState<CameraHealth>("idle")
  const [cameraPermission, setCameraPermission] = useState<PermissionState | "checking" | "unsupported">("checking")

  const managerRef = useRef<ScreenCaptureManager | null>(null);
  const cameraManagerRef = useRef<CameraCaptureManager | null>(null)

  const [cameraStream, setCameraStream] = useState<MediaStream | null>(null)

// checking if it is null then only add screenCapture in the current  
  if (managerRef.current == null) {
    managerRef.current = new ScreenCaptureManager()
  }

  if (cameraManagerRef.current == null){
    cameraManagerRef.current = new CameraCaptureManager()
  }

  const handleStartCapture = async () => {
    // creating function level current instence
    const manager = managerRef.current

    if(!manager) return

    setError(null)

    try {
      // call capture method 
      const capturePromise = manager.startCapture()
      //  after calling capture method getState will also update behind the scne so we use that to update state 
      setCaptureState(manager.getState())

      const stream = await capturePromise
      setStream(stream)
      
    } catch (error) {
      setError(error instanceof Error ? error.message : "Failed to start screen capture")
    }finally{
      setCaptureState(manager.getState())
    }

  }


  const handleStopCapture = async () => {
    setError(null)

    const manager = managerRef.current
    if (!manager) return


    try {
      manager.stopCapture()  
      setStream(null)
    } catch (error) {

      setError(
            error instanceof Error
                ? error.message
                : 'Failed to stop screen capture.'
        )

    } finally{
      setCaptureState(manager.getState())
    }
  }

  const handleStartCamera = async () => {
    const manager = cameraManagerRef.current

    if(!manager) return

    setCameraError(null)
    setCameraHealth("idle")

    try {
      const capturePromise = manager.startCapture()
      setCameraState(manager.getState())
      const stream = await capturePromise
      setCameraStream(stream)
    } catch (error) {
      setCameraError(error instanceof Error ? error.message : "Failed to start camera capture")
      setCameraHealth("idle")
    }finally{
      setCameraState(manager.getState())
    }
  }

  const handleStopCamera = () => {
    const manager = cameraManagerRef.current
    if (!manager) return

    setCameraError(null)

    try {
      manager.stopCapture()
      setCameraStream(null)
      setCameraHealth("idle")
    } catch (error) {
      setCameraError(error instanceof Error ? error.message : "Failed to stop camera capture")
    } finally {
      setCameraState(manager.getState())
    }
  }

  


  useEffect(() => {
    const manager = cameraManagerRef.current
    if (!manager || !cameraStream) return

    const tracks = cameraStream.getVideoTracks()
    if (tracks.length === 0) return

    const updateHealth = () => {
      if (tracks.every(track => track.readyState === "ended")) {
        if (!manager.handleTrackEnded(tracks[0])) return
        setCameraState(manager.getState())
        setCameraStream(null)
        setCameraHealth("ended")
        return
      }

      setCameraHealth(tracks.every(track => track.muted) ? "muted" : "live")
    }

    const handleEnded = () => updateHealth()
    const handleMute = () => updateHealth()
    const handleUnmute = () => updateHealth()

    tracks.forEach(track => {
      track.addEventListener("ended", handleEnded)
      track.addEventListener("mute", handleMute)
      track.addEventListener("unmute", handleUnmute)
    })

    updateHealth()

    return () => {
      tracks.forEach(track => {
        track.removeEventListener("ended", handleEnded)
        track.removeEventListener("mute", handleMute)
        track.removeEventListener("unmute", handleUnmute)
      })
    }
  }, [cameraStream])

  useEffect(() => {
    let active = true
    let permissionStatus: PermissionStatus | undefined

    const watchCameraPermission = async () => {
      if (typeof navigator === "undefined" || !navigator.permissions?.query) {
        setCameraPermission("unsupported")
        return
      }

      try {
        permissionStatus = await navigator.permissions.query({ name: "camera" })
        if (!active) return

        setCameraPermission(permissionStatus.state)
        permissionStatus.addEventListener("change", handlePermissionChange)
      } catch {
        if (active) setCameraPermission("unsupported")
      }
    }

    const handlePermissionChange = () => {
      if (permissionStatus) setCameraPermission(permissionStatus.state)
    }

    void watchCameraPermission()

    return () => {
      active = false
      permissionStatus?.removeEventListener("change", handlePermissionChange)
    }
  }, [])


  return (
    <main className="capture-test">
      <h1>Screen Recorder</h1>
      <p>Screen Capture Manager test</p>

      <p role="status">Capture status: <strong>{captureState}</strong></p>
      <p role="status">Camera status: <strong>{cameraState}</strong></p>
      <p role="status">Camera health: <strong>{cameraHealth}</strong></p>
      <p role="status">Camera permission: <strong>{cameraPermission}</strong></p>

      <div className="capture-actions">
        <button type="button" onClick={handleStartCapture} disabled={captureState !== 'idle'}>
          {captureState === 'requesting' ? 'Waiting for permission…' : 'Share Screen'}
        </button>
        
      
        <button type="button" onClick={handleStopCapture} disabled={captureState !== 'capturing'}>
          Stop Capture
        </button>
        <button type="button" onClick={handleStartCamera} disabled={cameraState !== 'idle'}>
          {cameraState === 'requesting' ? 'Waiting for camera permission…' : 'Enable Camera'}
        </button>
        <button type="button" onClick={handleStopCamera} disabled={cameraState !== 'capturing'}>
          Stop Camera
        </button>
      </div>

      {error && <p role="alert" className="capture-error">{error}</p>}
      <div className='preview'>

        {stream && <ScreenPreview stream={stream} />}
        {cameraStream && <CameraPreview cameraStream={cameraStream}/>}
      </div>

      {cameraError && <p role='alert' className="capture-error">{cameraError}</p>}
    </main>
  )
}

export default App
