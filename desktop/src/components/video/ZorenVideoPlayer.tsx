import React, { useEffect, useRef, useState } from 'react';
import { Button, Select, Space, Spin } from 'antd';
import {
  BackwardOutlined,
  FastBackwardOutlined,
  FastForwardOutlined,
  ForwardOutlined,
} from '@ant-design/icons';

interface ZorenVideoPlayerProps {
  filePath: string;
  autoPlay?: boolean;
  maxHeightClass?: string;
}

const SPEED_OPTIONS = [
  { value: 0.5, label: '0.5x' },
  { value: 0.75, label: '0.75x' },
  { value: 1, label: '1.0x (Chuẩn)' },
  { value: 1.25, label: '1.25x' },
  { value: 1.5, label: '1.5x' },
  { value: 2, label: '2.0x' },
];

export const ZorenVideoPlayer: React.FC<ZorenVideoPlayerProps> = ({
  filePath,
  autoPlay = false,
  maxHeightClass = 'max-h-[480px]',
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [mediaUrl, setMediaUrl] = useState<string>('');
  const [playbackRate, setPlaybackRate] = useState<number>(1);

  useEffect(() => {
    let active = true;
    if (!filePath) {
      setMediaUrl('');
      return;
    }
    if (window.zorenDesktop?.getMediaUrl) {
      window.zorenDesktop
        .getMediaUrl(filePath)
        .then((url) => {
          if (active) setMediaUrl(url);
        })
        .catch(() => {
          if (active) {
            setMediaUrl(`zoren-media://local?path=${encodeURIComponent(filePath)}`);
          }
        });
    } else {
      setMediaUrl(`zoren-media://local?path=${encodeURIComponent(filePath)}`);
    }
    return () => {
      active = false;
    };
  }, [filePath]);

  const handleSeekBy = (deltaSec: number) => {
    const el = videoRef.current;
    if (!el) return;
    const duration = Number.isFinite(el.duration) ? el.duration : el.currentTime + Math.abs(deltaSec);
    el.currentTime = Math.max(0, Math.min(duration, el.currentTime + deltaSec));
  };

  const handleSpeedChange = (rate: number) => {
    setPlaybackRate(rate);
    if (videoRef.current) {
      videoRef.current.playbackRate = rate;
    }
  };

  return (
    <div className="space-y-2.5">
      <div className="rounded-2xl overflow-hidden bg-black border border-slate-700/90 shadow-2xl min-h-[240px] flex items-center justify-center">
        {!mediaUrl ? (
          <Spin tip="Đang tải trình phát video..." />
        ) : (
          <video
            ref={videoRef}
            key={mediaUrl}
            src={mediaUrl}
            controls
            playsInline
            autoPlay={autoPlay}
            preload="metadata"
            onLoadedMetadata={() => {
              if (videoRef.current) {
                videoRef.current.playbackRate = playbackRate;
              }
            }}
            className={`w-full ${maxHeightClass} mx-auto bg-black`}
          />
        )}
      </div>

      {/* Thanh điều khiển Tua nhanh & Tốc độ phát */}
      <div className="rounded-xl bg-[#0c111f] border border-slate-800 px-3.5 py-2 flex flex-wrap items-center justify-between gap-2">
        <Space size={6} wrap>
          <Button
            size="small"
            icon={<FastBackwardOutlined />}
            onClick={() => handleSeekBy(-30)}
          >
            -30s
          </Button>
          <Button
            size="small"
            icon={<BackwardOutlined />}
            onClick={() => handleSeekBy(-10)}
          >
            -10s
          </Button>
          <Button
            size="small"
            icon={<ForwardOutlined />}
            onClick={() => handleSeekBy(10)}
          >
            +10s
          </Button>
          <Button
            size="small"
            icon={<FastForwardOutlined />}
            onClick={() => handleSeekBy(30)}
          >
            +30s
          </Button>
        </Space>

        <Space size={8}>
          <span className="text-xs text-slate-400">Tốc độ phát:</span>
          <Select
            size="small"
            value={playbackRate}
            onChange={handleSpeedChange}
            options={SPEED_OPTIONS}
            style={{ width: 120 }}
          />
        </Space>
      </div>
    </div>
  );
};
