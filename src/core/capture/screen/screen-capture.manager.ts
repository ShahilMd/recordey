import type { CaptureState } from "../capture.types";

export class ScreenCaptureManager {
    private state: CaptureState = "idle";
    private stream: MediaStream | null = null;

    async startCapture(): Promise<MediaStream> {

        if (typeof navigator === "undefined" || typeof navigator.mediaDevices?.getDisplayMedia !== "function") {

            throw new Error("Screen capture is not supported in this browser.");

        }

        if (this.state !== "idle") {
            throw new Error("Screen capture is already active or pending.");
        }

        this.state = "requesting";

        try {
            const captureStream = await navigator.mediaDevices.getDisplayMedia({
                video: true,
                audio: false,
            });

            this.stream = captureStream;
            this.state = "capturing";
            this.attachStream(captureStream)

            return captureStream;
        } catch (error) {
            this.state = "idle";
            throw error;
        }
    }

    handleCaptureEnd(track : MediaStreamTrack):boolean {
        if(!this.stream?.getTracks().includes(track)){
            return false
        }

        this.stream = null
        this.state = "idle"

        return true
    }

    private handleTrackEndedEvent = (event: Event): void =>{
        this.handleCaptureEnd(event.target as MediaStreamTrack)
    }

    private attachStream = (stream : MediaStream): void => {
        for (const track of stream.getTracks()) {
            track.addEventListener("ended", this.handleTrackEndedEvent)
        }
    }

    private detachStream = (stream : MediaStream): void => {
        for (const track of stream.getTracks()) {
            track.removeEventListener("ended", this.handleTrackEndedEvent)
        }
    }

    getStream(): MediaStream | null {
        return this.stream
    }

    stopCapture(): void {
        if (!this.stream) {
            if (this.state == "requesting") {
                throw new Error("Screen capture request is still pending. Cannot stop capture.");
            }
            return
        }

        const tracks = this.stream.getTracks()

        tracks.forEach(track => {
            track.stop()
        });

        this.stream = null
        this.state = "idle"


    }

    getState(): CaptureState {
        return this.state
    }

}
