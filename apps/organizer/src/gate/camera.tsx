import { useEffect, useRef, useState } from 'react';
import { Alert } from '@eventflow/ui';
import { type ScannerWorker } from './worker-client';

const OFFLINE_CAMERA_SCAN_INTERVAL_MS = 160;

export function GateCamera({
  worker,
  onCode,
}: {
  worker: ScannerWorker;
  onCode: (code: string) => void;
}) {
  const video = useRef<HTMLVideoElement>(null),
    [failed, setFailed] = useState(false);

  useEffect(() => {
    const element = video.current;
    if (!element) return;
    let stopped = false,
      stream: MediaStream | undefined,
      timer: ReturnType<typeof setInterval> | undefined,
      busy = false;

    const stop = () => {
      stopped = true;
      clearInterval(timer);
      stream?.getTracks().forEach((t) => t.stop());
      element.srcObject = null;
    };

    void (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: { facingMode: { ideal: 'environment' } },
        });
        if (stopped) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        for (const track of stream.getVideoTracks())
          track.addEventListener(
            'ended',
            () => {
              stop();
              setFailed(true);
            },
            { once: true },
          );
        element.srcObject = stream;
        await element.play();
        if (stopped) return;
        const canvas = document.createElement('canvas'),
          context = canvas.getContext('2d', { willReadFrequently: true });
        if (!context) throw new Error('Canvas unavailable');

        timer = setInterval(() => {
          if (
            busy ||
            stopped ||
            element.readyState < 2 ||
            !element.videoWidth ||
            !element.videoHeight
          )
            return;
          busy = true;
          void (async () => {
            try {
              const ratio = Math.min(640 / element.videoWidth, 640 / element.videoHeight, 1);
              const nextWidth = Math.max(1, Math.round(element.videoWidth * ratio));
              const nextHeight = Math.max(1, Math.round(element.videoHeight * ratio));
              if (canvas.width !== nextWidth) canvas.width = nextWidth;
              if (canvas.height !== nextHeight) canvas.height = nextHeight;
              context.drawImage(element, 0, 0, canvas.width, canvas.height);
              const frame = context.getImageData(0, 0, canvas.width, canvas.height);
              const code = await worker.frame(frame);
              if (code && !stopped) {
                stop();
                onCode(code);
              }
            } catch {
              if (!stopped) {
                stop();
                setFailed(true);
              }
            } finally {
              busy = false;
            }
          })();
        }, OFFLINE_CAMERA_SCAN_INTERVAL_MS);
      } catch {
        if (!stopped) {
          stop();
          setFailed(true);
        }
      }
    })();
    return stop;
  }, [worker, onCode]);

  return failed ? (
    <Alert>Камера недоступна. Введите код вручную.</Alert>
  ) : (
    <video className="check-in-video" ref={video} playsInline muted aria-label="Камера сканера" />
  );
}
