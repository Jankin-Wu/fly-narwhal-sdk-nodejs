export const ServerEndpoints = {
  version: '/api/config/version',
  clientActivate: '/api/client/activate',
  clientMe: '/api/client/me',
  updateStart: '/api/config/update/start',
  analyze: '/api/analysis/analyze',
  seasonStatus: '/api/analysis/season/status',
  analysisStatus: '/api/analysis/status',
  segments: '/api/analysis/segments',
  smartSkipConfig: '/api/analysis/smart-skip-config',
  hardwareAcceleration: '/api/analysis/hardware-acceleration',
  thumbnailsGenerate: '/api/analysis/thumbnails/generate',
  thumbnailsStatus: '/api/analysis/thumbnails/status',
  thumbnailsSprite: '/api/analysis/thumbnails/sprite',
  danmaku: '/api/danmu/get',
  thumbnailScanRun: (id: number) => `/api/analysis/thumbnails/scan/runs/${id}`,
  thumbnailScanRunFailures: (id: number) =>
    `/api/analysis/thumbnails/scan/runs/${id}/failures`,
} as const;
