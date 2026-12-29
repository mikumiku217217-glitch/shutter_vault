import React, { useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import { AnimatePresence, motion } from 'motion/react';
import {
  ChevronLeft,
  ChevronRight,
  Compass,
  ExternalLink,
  Layers,
  Loader2,
  MapPin,
  Navigation,
  Play,
  Route,
  ScanSearch,
  Search,
  X,
} from 'lucide-react';
import type { MapSearchResult, PhotoItem } from '../../shared/types';
import { api, getThumbUrl } from '../api';
import { APPLE_SPRING_SHEET } from '../appleMotion';

type MapStyleKey = 'standard' | 'dark' | 'satellite';

interface MapStyleDef {
  key: MapStyleKey;
  label: string;
  url: string;
  attribution: string;
  maxZoom: number;
}

const MAP_STYLES: Record<MapStyleKey, MapStyleDef> = {
  standard: {
    key: 'standard',
    label: '標準',
    url: 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',
    attribution: '&copy; OpenStreetMap contributors',
    maxZoom: 19,
  },
  dark: {
    key: 'dark',
    label: 'ダーク',
    url: 'https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png',
    attribution: '&copy; OpenStreetMap &copy; CARTO',
    maxZoom: 19,
  },
  satellite: {
    key: 'satellite',
    label: '航空写真',
    url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
    attribution: 'Tiles &copy; Esri',
    maxZoom: 18,
  },
};

interface PhotoCluster {
  id: string;
  lat: number;
  lon: number;
  photos: PhotoItem[];
  cover: PhotoItem;
}

interface MapViewProps {
  photos: PhotoItem[];
  onOpenLightboxById: (photoId: number) => void;
  onRefresh: () => Promise<void>;
}

/** 2点間の距離（km）を Haversine 公式で算出 */
function distanceKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (ch) => {
    const map: Record<string, string> = {
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;',
    };
    return map[ch] || ch;
  });
}

export const MapView: React.FC<MapViewProps> = ({ photos, onOpenLightboxById, onRefresh }) => {
  const mapElRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const tileLayerRef = useRef<L.TileLayer | null>(null);
  const markerLayerRef = useRef<L.LayerGroup | null>(null);
  const routeLayerRef = useRef<L.LayerGroup | null>(null);
  const hasFittedInitialRef = useRef(false);

  const [mapStyle, setMapStyle] = useState<MapStyleKey>('standard');
  const [showRoute, setShowRoute] = useState(true);
  const [showTimeline, setShowTimeline] = useState(true);
  const [zoomVersion, setZoomVersion] = useState(0);

  const [selectedCluster, setSelectedCluster] = useState<PhotoCluster | null>(null);
  const [focusedPhotoId, setFocusedPhotoId] = useState<number | null>(null);

  // 地名検索
  const [placeQuery, setPlaceQuery] = useState('');
  const [searchResults, setSearchResults] = useState<MapSearchResult[]>([]);
  const [searchingPlace, setSearchingPlace] = useState(false);

  // 既存GPS一括読込
  const [scanningGps, setScanningGps] = useState(false);
  const [scanMessage, setScanMessage] = useState('');

  // 位置情報あり（撮影日時昇順：ルート＆タイムライン用）
  const geoPhotos = useMemo(() => {
    return photos
      .filter((p) => p.latitude != null && p.longitude != null)
      .sort((a, b) => a.takenAt.localeCompare(b.takenAt));
  }, [photos]);

  // 旅のサマリー統計（総移動距離 km & スポット数）
  const tripStats = useMemo(() => {
    let totalKm = 0;
    const spotKeys = new Set<string>();
    for (let i = 0; i < geoPhotos.length; i++) {
      const p = geoPhotos[i];
      if (p.latitude == null || p.longitude == null) continue;
      spotKeys.add(`${p.latitude.toFixed(3)},${p.longitude.toFixed(3)}`);
      if (i > 0) {
        const prev = geoPhotos[i - 1];
        if (prev.latitude != null && prev.longitude != null) {
          totalKm += distanceKm(prev.latitude, prev.longitude, p.latitude, p.longitude);
        }
      }
    }
    return {
      spotsCount: spotKeys.size,
      totalKm,
    };
  }, [geoPhotos]);

  // Leaflet マップ初期化
  useEffect(() => {
    if (!mapElRef.current || mapRef.current) return;

    const map = L.map(mapElRef.current, {
      center: [35.6812, 139.7671],
      zoom: 6,
      zoomControl: false,
      preferCanvas: true,
    });

    L.control.zoom({ position: 'bottomright' }).addTo(map);

    const styleDef = MAP_STYLES.standard;
    tileLayerRef.current = L.tileLayer(styleDef.url, {
      attribution: styleDef.attribution,
      maxZoom: styleDef.maxZoom,
    }).addTo(map);

    routeLayerRef.current = L.layerGroup().addTo(map);
    markerLayerRef.current = L.layerGroup().addTo(map);

    map.on('zoomend moveend', () => {
      setZoomVersion((v) => v + 1);
    });

    mapRef.current = map;

    return () => {
      map.remove();
      mapRef.current = null;
      tileLayerRef.current = null;
      markerLayerRef.current = null;
      routeLayerRef.current = null;
    };
  }, []);

  // 地図スタイル切替（標準 / ダーク / 航空写真）
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (tileLayerRef.current) {
      map.removeLayer(tileLayerRef.current);
    }
    const def = MAP_STYLES[mapStyle];
    tileLayerRef.current = L.tileLayer(def.url, {
      attribution: def.attribution,
      maxZoom: def.maxZoom,
    }).addTo(map);
    tileLayerRef.current.bringToBack();
  }, [mapStyle]);

  // 初回フィット
  useEffect(() => {
    const map = mapRef.current;
    if (!map || geoPhotos.length === 0) return;
    if (!hasFittedInitialRef.current) {
      hasFittedInitialRef.current = true;
      const bounds = L.latLngBounds(
        geoPhotos.map((p) => [p.latitude!, p.longitude!] as [number, number]),
      );
      map.fitBounds(bounds, { padding: [70, 70], maxZoom: 14 });
    }
  }, [geoPhotos]);

  // ズームレベルに応じたクラスタリング＋サムネイルピン描画
  useEffect(() => {
    const map = mapRef.current;
    const markerLayer = markerLayerRef.current;
    const routeLayer = routeLayerRef.current;
    if (!map || !markerLayer || !routeLayer) return;

    markerLayer.clearLayers();
    routeLayer.clearLayers();

    // 1. 旅の足跡ルート線（撮影時間順）
    if (showRoute && geoPhotos.length >= 2) {
      const latlngs = geoPhotos.map((p) => [p.latitude!, p.longitude!] as [number, number]);
      L.polyline(latlngs, {
        color: '#0A84FF',
        weight: 6,
        opacity: 0.28,
        lineCap: 'round',
        lineJoin: 'round',
      }).addTo(routeLayer);
      L.polyline(latlngs, {
        color: '#38bdf8',
        weight: 2.8,
        opacity: 0.92,
        dashArray: '8 7',
        lineCap: 'round',
        lineJoin: 'round',
      }).addTo(routeLayer);
    }

    // 2. ピクセル距離ベースのクラスタリング
    const CLUSTER_RADIUS_PX = 58;
    const clusters: Array<PhotoCluster & { point: L.Point }> = [];

    for (const p of geoPhotos) {
      if (p.latitude == null || p.longitude == null) continue;
      const pt = map.latLngToLayerPoint([p.latitude, p.longitude]);
      let matched: (PhotoCluster & { point: L.Point }) | null = null;

      for (const c of clusters) {
        if (pt.distanceTo(c.point) <= CLUSTER_RADIUS_PX) {
          matched = c;
          break;
        }
      }

      if (matched) {
        matched.photos.push(p);
        const n = matched.photos.length;
        matched.lat = (matched.lat * (n - 1) + p.latitude) / n;
        matched.lon = (matched.lon * (n - 1) + p.longitude) / n;
      } else {
        clusters.push({
          id: `c_${p.id}`,
          lat: p.latitude,
          lon: p.longitude,
          photos: [p],
          cover: p,
          point: pt,
        });
      }
    }

    // 3. サムネイルピンを描画
    for (const cluster of clusters) {
      const thumbUrl = getThumbUrl(cluster.cover);
      const isFocused =
        focusedPhotoId !== null && cluster.photos.some((p) => p.id === focusedPhotoId);
      const countBadge =
        cluster.photos.length > 1
          ? `<span class="sv-thumb-pin-badge">${cluster.photos.length}</span>`
          : '';

      const html = `
        <div class="sv-thumb-pin ${isFocused ? 'is-active' : ''}">
          ${
            thumbUrl
              ? `<img src="${escapeHtml(thumbUrl)}" alt="" loading="lazy" />`
              : `<div style="width:100%;height:100%;border-radius:11px;background:#27272a;display:flex;align-items:center;justify-content:center;color:#fff;font-size:11px;font-weight:700;">${cluster.photos.length}</div>`
          }
          ${countBadge}
        </div>
      `;

      const icon = L.divIcon({
        html,
        className: 'sv-thumb-pin-wrapper',
        iconSize: [54, 62],
        iconAnchor: [27, 62],
      });

      const marker = L.marker([cluster.lat, cluster.lon], {
        icon,
        zIndexOffset: isFocused ? 500 : cluster.photos.length,
      });

      marker.on('click', (ev) => {
        L.DomEvent.stopPropagation(ev);
        setSelectedCluster(cluster);
        setFocusedPhotoId(cluster.cover.id);
      });

      marker.addTo(markerLayer);
    }
  }, [geoPhotos, showRoute, focusedPhotoId, zoomVersion]);

  useEffect(() => {
    if (!selectedCluster) return;
    const ids = new Set(selectedCluster.photos.map((p) => p.id));
    const refreshed = photos.filter(
      (p) => ids.has(p.id) && p.latitude != null && p.longitude != null,
    );
    if (refreshed.length === 0) {
      setSelectedCluster(null);
    } else if (refreshed.length !== selectedCluster.photos.length) {
      setSelectedCluster({
        ...selectedCluster,
        photos: refreshed,
        cover: refreshed[0],
      });
    }
  }, [photos]);

  const handlePlaceSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!placeQuery.trim()) return;
    setSearchingPlace(true);
    try {
      const results = await api.searchMapPlaces(placeQuery.trim());
      setSearchResults(results);
    } finally {
      setSearchingPlace(false);
    }
  };

  const handleSelectPlace = (res: MapSearchResult) => {
    setSearchResults([]);
    setPlaceQuery(res.displayName.split(',')[0]);
    mapRef.current?.flyTo([res.lat, res.lon], 14, { duration: 0.9 });
  };

  const handleFitAllPins = () => {
    const map = mapRef.current;
    if (!map || geoPhotos.length === 0) return;
    const bounds = L.latLngBounds(
      geoPhotos.map((p) => [p.latitude!, p.longitude!] as [number, number]),
    );
    map.fitBounds(bounds, { padding: [70, 70], maxZoom: 14 });
  };

  const handleScanGps = async () => {
    setScanningGps(true);
    setScanMessage('');
    try {
      const res = await api.scanExistingGps();
      if (res.updated > 0) {
        setScanMessage(`${res.updated}件の位置情報を読み込みました！`);
        hasFittedInitialRef.current = false;
        await onRefresh();
      } else {
        setScanMessage(
          res.scanned === 0
            ? 'すべての写真を確認済みです'
            : `${res.scanned}件を確認しましたが新しいGPS情報は見つかりませんでした`,
        );
      }
      setTimeout(() => setScanMessage(''), 4000);
    } finally {
      setScanningGps(false);
    }
  };

  const focusTimelinePhoto = (photo: PhotoItem) => {
    setFocusedPhotoId(photo.id);
    if (photo.latitude != null && photo.longitude != null) {
      const currentZoom = mapRef.current?.getZoom() ?? 12;
      mapRef.current?.flyTo([photo.latitude, photo.longitude], Math.max(currentZoom, 13), {
        duration: 0.7,
      });
      setSelectedCluster({
        id: `single_${photo.id}`,
        lat: photo.latitude,
        lon: photo.longitude,
        photos: [photo],
        cover: photo,
      });
    }
  };

  const focusedTimelineIndex = useMemo(
    () => geoPhotos.findIndex((p) => p.id === focusedPhotoId),
    [geoPhotos, focusedPhotoId],
  );

  const stepTimeline = (delta: number) => {
    if (geoPhotos.length === 0) return;
    const nextIdx =
      focusedTimelineIndex < 0
        ? 0
        : Math.max(0, Math.min(geoPhotos.length - 1, focusedTimelineIndex + delta));
    focusTimelinePhoto(geoPhotos[nextIdx]);
  };

  return (
    <div className="relative flex-1 w-full h-full overflow-hidden bg-[#0a0a0e] sv-map-container pt-16 sm:pt-[64px] isolate">
      {/* Leaflet 地図本体 */}
      <div ref={mapElRef} className="w-full h-full z-0" />

      {/* 左上：Googleマップ風の地名検索バー＆操作ピル */}
      <div className="absolute top-[74px] sm:top-[76px] left-3 right-3 sm:right-auto z-20 flex flex-col gap-2 max-w-md pointer-events-none">
        <div className="flex items-center gap-2 pointer-events-auto">
          <form onSubmit={handlePlaceSearch} className="relative flex-1 min-w-[200px]">
            <Search className="w-3.5 h-3.5 text-white/55 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={placeQuery}
              onChange={(e) => setPlaceQuery(e.target.value)}
              placeholder="地名・スポットを検索（例: 箱根、名古屋駅）"
              className="w-full pl-9 pr-9 py-2 rounded-full apple-pill-glass text-xs text-white placeholder-white/45 focus:outline-none focus:ring-2 focus:ring-[#0A84FF]/70"
            />
            {searchingPlace ? (
              <Loader2 className="w-3.5 h-3.5 text-[#0A84FF] animate-spin absolute right-3 top-1/2 -translate-y-1/2" />
            ) : (
              placeQuery && (
                <button
                  type="button"
                  onClick={() => {
                    setPlaceQuery('');
                    setSearchResults([]);
                  }}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-0.5 text-white/50 hover:text-white cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )
            )}
          </form>

          {geoPhotos.length > 0 && (
            <button
              onClick={handleFitAllPins}
              className="apple-press p-2 rounded-full apple-pill-glass text-white/85 hover:text-white cursor-pointer shrink-0"
              title="すべてのピンが収まるように表示"
            >
              <Compass className="w-4 h-4 text-[#64D2FF]" />
            </button>
          )}
        </div>

        {/* 地名検索候補ドロップダウン */}
        {searchResults.length > 0 && (
          <div className="glass-panel rounded-2xl overflow-hidden divide-y divide-white/[0.06] pointer-events-auto">
            {searchResults.map((res, i) => (
              <button
                key={`${res.lat}-${res.lon}-${i}`}
                onClick={() => handleSelectPlace(res)}
                className="w-full px-3.5 py-2.5 text-left text-xs text-white/85 hover:bg-white/[0.1] flex items-start gap-2 cursor-pointer"
              >
                <MapPin className="w-3.5 h-3.5 text-[#FF453A] shrink-0 mt-0.5" />
                <span className="line-clamp-2">{res.displayName}</span>
              </button>
            ))}
          </div>
        )}

        {/* 機能ツールピル（ルート表示・GPS一括読込） */}
        <div className="flex items-center gap-1.5 flex-wrap pointer-events-auto">
          <button
            onClick={() => setShowRoute((v) => !v)}
            className={`apple-press inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium cursor-pointer ${
              showRoute
                ? 'bg-[#0A84FF] text-white shadow-lg shadow-[#0A84FF]/35'
                : 'apple-pill-glass text-white/80 hover:text-white'
            }`}
          >
            <Route className="w-3.5 h-3.5" />
            ルート線
          </button>

          <button
            onClick={() => void handleScanGps()}
            disabled={scanningGps}
            className="apple-press inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full apple-pill-glass text-xs font-medium text-white/85 hover:text-white disabled:opacity-50 cursor-pointer"
            title="すでに取り込んだ写真からGPS情報を読み取る"
          >
            {scanningGps ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin text-[#64D2FF]" />
            ) : (
              <ScanSearch className="w-3.5 h-3.5 text-[#64D2FF]" />
            )}
            既存GPS読込
          </button>
        </div>

        {scanMessage && (
          <div className="px-3 py-1.5 rounded-xl glass-panel text-xs text-[#64D2FF] pointer-events-auto">
            {scanMessage}
          </div>
        )}
      </div>

      {/* 右上：旅のミニ記録サマリーカード */}
      <div className="hidden md:flex absolute top-[76px] right-3 z-20 items-center gap-3 px-3.5 py-2 rounded-2xl apple-pill-glass text-xs">
        <div className="flex items-center gap-1.5">
          <MapPin className="w-3.5 h-3.5 text-[#FF453A]" />
          <span className="text-white/55">スポット</span>
          <span className="font-bold text-white tabular-nums">{tripStats.spotsCount}</span>
        </div>
        <div className="w-px h-3.5 bg-white/15" />
        <div className="flex items-center gap-1.5">
          <Navigation className="w-3.5 h-3.5 text-[#64D2FF]" />
          <span className="text-white/55">総移動</span>
          <span className="font-bold text-white tabular-nums">
            {tripStats.totalKm >= 1
              ? `約 ${tripStats.totalKm.toFixed(1)} km`
              : `${Math.round(tripStats.totalKm * 1000)} m`}
          </span>
        </div>
        <div className="w-px h-3.5 bg-white/15" />
        <div className="text-white/60 tabular-nums">
          GPSあり <span className="text-white font-semibold">{geoPhotos.length}</span> /{' '}
          {photos.length}
        </div>
      </div>

      {/* 左下：Googleマップ風のレイヤー切替（標準 / ダーク / 航空写真） */}
      <div
        className={`absolute left-3 z-20 flex items-center gap-1 p-1 rounded-2xl apple-pill-glass transition-all ${
          showTimeline && geoPhotos.length > 0 ? 'bottom-[110px]' : 'bottom-4'
        }`}
      >
        <Layers className="w-3.5 h-3.5 text-white/55 ml-1.5 mr-0.5" />
        {(['standard', 'dark', 'satellite'] as MapStyleKey[]).map((key) => (
          <button
            key={key}
            onClick={() => setMapStyle(key)}
            className={`apple-press px-2.5 py-1 rounded-xl text-[11px] font-medium cursor-pointer ${
              mapStyle === key
                ? 'bg-[#0A84FF] text-white shadow'
                : 'text-white/70 hover:text-white hover:bg-white/10'
            }`}
          >
            {MAP_STYLES[key].label}
          </button>
        ))}
      </div>

      {/* GPS付き写真が0枚のときの案内オーバーレイ */}
      {geoPhotos.length === 0 && (
        <div className="absolute inset-x-0 bottom-16 z-10 flex justify-center px-4 pointer-events-none">
          <div className="glass-panel rounded-2xl px-4 py-3 text-center max-w-md pointer-events-auto">
            <div className="text-xs font-semibold text-white">
              位置情報（GPS）付きの写真・動画がまだありません
            </div>
            <p className="text-[11px] text-white/60 mt-1">
              GPS情報を含む写真を取り込むか、左上の「既存GPS読込」を押すと撮影地点にサムネイルピンが表示されます。
            </p>
          </div>
        </div>
      )}

      {/* 右側：選択スポットの写真パネル */}
      <AnimatePresence>
        {selectedCluster && (
          <motion.div
            initial={{ opacity: 0, x: 24 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: 24 }}
            transition={APPLE_SPRING_SHEET}
            className="absolute top-[128px] right-3 bottom-[114px] w-80 max-w-[calc(100vw-24px)] z-30 glass-panel rounded-3xl flex flex-col overflow-hidden"
          >
            <div className="px-4 py-3 border-b border-white/[0.08] flex items-center justify-between shrink-0">
              <div className="min-w-0">
                <div className="text-xs font-semibold text-white truncate">
                  {selectedCluster.cover.locationName ||
                    `${selectedCluster.lat.toFixed(4)}, ${selectedCluster.lon.toFixed(4)}`}
                </div>
                <div className="text-[11px] text-white/50">
                  この周辺の写真・動画 {selectedCluster.photos.length} 件
                </div>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                <a
                  href={`https://www.google.com/maps/search/?api=1&query=${selectedCluster.lat},${selectedCluster.lon}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="apple-press inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#0A84FF]/20 hover:bg-[#0A84FF]/35 text-[11px] font-medium text-[#64D2FF]"
                  title="Googleマップで開く"
                >
                  <ExternalLink className="w-3 h-3" />
                  Googleマップ
                </a>
                <button
                  onClick={() => setSelectedCluster(null)}
                  className="p-1.5 rounded-full text-white/55 hover:text-white hover:bg-white/10 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-3 grid grid-cols-2 gap-2 content-start">
              {selectedCluster.photos.map((p) => {
                const thumb = getThumbUrl(p);
                return (
                  <div
                    key={p.id}
                    className="group relative aspect-[4/3] rounded-xl overflow-hidden bg-zinc-900 ring-1 ring-white/10"
                  >
                    <button
                      onClick={() => onOpenLightboxById(p.id)}
                      className="w-full h-full block cursor-pointer"
                    >
                      {thumb ? (
                        <img
                          src={thumb}
                          alt={p.baseName}
                          loading="lazy"
                          className="w-full h-full object-cover transition duration-200 group-hover:scale-105"
                        />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center text-[10px] text-white/40">
                          {p.baseName}
                        </div>
                      )}
                    </button>
                    {p.mediaType === 'video' && (
                      <span className="absolute top-1.5 left-1.5 w-5 h-5 rounded-full bg-black/70 text-[#BF5AF2] flex items-center justify-center pointer-events-none">
                        <Play className="w-2.5 h-2.5 fill-current" />
                      </span>
                    )}
                    <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 to-transparent px-2 py-1 pointer-events-none">
                      <div className="text-[10px] text-white/90 truncate">{p.baseName}</div>
                      <div className="text-[9px] text-white/55">{p.takenAt.slice(0, 16)}</div>
                    </div>
                  </div>
                );
              })}
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* 下部：マップ連動タイムラインバー（旅の追体験） */}
      {geoPhotos.length > 0 && (
        <div className="absolute bottom-3 inset-x-3 z-20 flex flex-col items-center pointer-events-none">
          {showTimeline ? (
            <div className="w-full max-w-4xl apple-pill-glass rounded-2xl px-2.5 py-2 flex items-center gap-2 pointer-events-auto">
              <button
                onClick={() => stepTimeline(-1)}
                className="apple-press p-1.5 rounded-full bg-white/[0.08] hover:bg-white/[0.16] text-white/85 shrink-0 cursor-pointer"
                title="前の撮影地点へ"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>

              <div className="flex-1 overflow-x-auto flex items-center gap-1.5 py-0.5">
                {geoPhotos.map((p) => {
                  const active = p.id === focusedPhotoId;
                  const thumb = getThumbUrl(p);
                  return (
                    <button
                      key={p.id}
                      onClick={() => focusTimelinePhoto(p)}
                      className={`apple-press relative shrink-0 h-12 aspect-[4/3] rounded-lg overflow-hidden cursor-pointer ${
                        active
                          ? 'ring-2 ring-[#0A84FF] scale-105 opacity-100'
                          : 'opacity-65 hover:opacity-100 ring-1 ring-white/15'
                      }`}
                      title={`${p.takenAt} - ${p.baseName}`}
                    >
                      {thumb ? (
                        <img
                          src={thumb}
                          alt={p.baseName}
                          loading="lazy"
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <div className="w-full h-full bg-zinc-900" />
                      )}
                      {p.mediaType === 'video' && (
                        <span className="absolute top-0.5 left-0.5 w-3.5 h-3.5 rounded-full bg-black/75 text-[#BF5AF2] flex items-center justify-center">
                          <Play className="w-2 h-2 fill-current" />
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>

              <button
                onClick={() => stepTimeline(1)}
                className="apple-press p-1.5 rounded-full bg-white/[0.08] hover:bg-white/[0.16] text-white/85 shrink-0 cursor-pointer"
                title="次の撮影地点へ"
              >
                <ChevronRight className="w-4 h-4" />
              </button>

              <button
                onClick={() => setShowTimeline(false)}
                className="p-1 rounded-full text-white/45 hover:text-white cursor-pointer shrink-0"
                title="タイムラインを隠す"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          ) : (
            <button
              onClick={() => setShowTimeline(true)}
              className="apple-press px-3.5 py-1.5 rounded-full apple-pill-glass text-xs font-medium text-white/85 hover:text-white pointer-events-auto cursor-pointer"
            >
              旅のタイムラインを表示 ({geoPhotos.length})
            </button>
          )}
        </div>
      )}
    </div>
  );
};
