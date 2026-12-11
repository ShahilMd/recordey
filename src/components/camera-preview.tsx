import { useEffect, useRef } from "react"


interface cameraPreviewProps {
    cameraStream : MediaStream | null
}

export function CameraPreview({ cameraStream } : cameraPreviewProps){

    const cameraStremRef = useRef<HTMLVideoElement | null>(null)

    useEffect(() => {

        const cameraVideo = cameraStremRef.current

        if(cameraVideo && cameraStream){
            cameraVideo.srcObject = cameraStream
        }

        return (() => {
            if(cameraVideo) cameraVideo.srcObject = null
        })
    }, [cameraStream])

    return(
        <div>
            <video ref={cameraStremRef} autoPlay muted playsInline className="cameraPreview" aria-label="Camera preview"/>
        </div>
    )
}