import type { CaptureState } from "../capture.types";


export class CameraCaptureManager {
    private cameraState : CaptureState = "idle"
    private cameraStream: MediaStream | null = null

    async startCapture(): Promise<MediaStream>{

        if(typeof navigator === "undefined" || typeof navigator.mediaDevices?.getUserMedia !== "function"){
            throw new Error("Camera access requires a secure context (HTTPS or localhost) and a browser that supports getUserMedia.");
        }
        
        if(this.cameraState != "idle"){
            throw new Error("Camera capture is already active or pending.");
        }

        this.cameraState = "requesting"

        try {
            
            const stream = await navigator.mediaDevices.getUserMedia({
                video: true,
                // audio: true
            })

            this.cameraStream = stream
            this.cameraState = "capturing"

            return stream
        } catch (error) {
            this.cameraState = "idle"
            throw error
        }

    }

    handleTrackEnded(track: MediaStreamTrack): boolean {
        if (!this.cameraStream?.getTracks().includes(track)) {
            return false
        }

        this.cameraState = "idle"
        this.cameraStream = null
        return true
    }

    getStream(): MediaStream | null{
        return this.cameraStream
    }

    stopCapture(): void {
        if (!this.cameraStream) {
            if (this.cameraState === "requesting") {
                throw new Error("Camera permission request is still pending. Cannot stop capture.");
            }
            return
        }

        this.cameraStream.getTracks().forEach(track => track.stop())
        this.cameraStream = null
        this.cameraState = "idle"
    }

    getState(): CaptureState{
        return this.cameraState
    }
    
}