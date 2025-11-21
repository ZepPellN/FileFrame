import React, { useState, useRef, useEffect, useMemo, Component, ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { 
  Upload, Camera, Film, Download, Save, Share2, Trash2, 
  Image as ImageIcon, RefreshCw, Plus, Folder, ChevronLeft,
  Edit3, Check, X, Grid, AlertCircle, MoreVertical, XCircle, Loader2
} from 'lucide-react';

// --- Types ---
type BorderStyle = 'white' | 'film';
type Tab = 'editor' | 'gallery';

interface Album {
  id: string;
  name: string;
  createdAt: number;
}

interface SavedImage {
  id: string;
  albumId: string;
  dataUrl: string;
  date: string;
  timestamp: number;
  width: number;
  height: number;
}

// --- Constants ---
const STORAGE_KEYS = {
  ALBUMS: 'filmframe_albums_v3',
  IMAGES: 'filmframe_images_v3'
};

const DEFAULT_ALBUM: Album = {
  id: 'default_roll',
  name: 'Camera Roll',
  createdAt: 0
};

// --- Error Boundary ---
interface ErrorBoundaryProps {
  children?: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
}

class ErrorBoundary extends React.Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError(error: any) {
    return { hasError: true };
  }

  componentDidCatch(error: any, errorInfo: any) {
    console.error("Uncaught error:", error, errorInfo);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen flex flex-col items-center justify-center p-8 text-center bg-slate-50">
            <AlertCircle size={48} className="text-red-500 mb-4" />
            <h2 className="text-xl font-bold text-gray-900 mb-2">Something went wrong</h2>
            <p className="text-gray-500 mb-6">We encountered an error displaying this page.</p>
            <button 
                onClick={() => {
                    localStorage.clear();
                    window.location.reload();
                }}
                className="px-6 py-3 bg-violet-600 text-white rounded-xl font-bold shadow-lg hover:bg-violet-700 transition-colors"
            >
                Reset App Data
            </button>
        </div>
      );
    }

    return this.props.children;
  }
}

// --- Custom Hooks ---
function useDebounce<T>(value: T, delay: number): T {
  const [debouncedValue, setDebouncedValue] = useState<T>(value);

  useEffect(() => {
    const handler = setTimeout(() => {
      setDebouncedValue(value);
    }, delay);

    return () => {
      clearTimeout(handler);
    };
  }, [value, delay]);

  return debouncedValue;
}

const App = () => {
  // --- Global State ---
  const [activeTab, setActiveTab] = useState<Tab>('editor');
  const [albums, setAlbums] = useState<Album[]>([]);
  const [savedImages, setSavedImages] = useState<SavedImage[]>([]);
  const [activeAlbumId, setActiveAlbumId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  
  // --- Editor State ---
  const [imageSrc, setImageSrc] = useState<string | null>(null);
  const [loadedImg, setLoadedImg] = useState<HTMLImageElement | null>(null);
  const [isImageLoading, setIsImageLoading] = useState(false);
  const [cameraModel, setCameraModel] = useState<string>('');
  const [filmStock, setFilmStock] = useState<string>('');
  const [borderStyle, setBorderStyle] = useState<BorderStyle>('white');
  const [showSaveModal, setShowSaveModal] = useState(false);
  
  // Debounced inputs to prevent lag on typing
  const debouncedCameraModel = useDebounce(cameraModel, 300);
  const debouncedFilmStock = useDebounce(filmStock, 300);
  
  // --- Save Modal State ---
  const [newAlbumName, setNewAlbumName] = useState('');
  const [selectedSaveAlbumId, setSelectedSaveAlbumId] = useState<string>(DEFAULT_ALBUM.id);
  const [isCreatingAlbum, setIsCreatingAlbum] = useState(false);

  // --- Refs ---
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // --- Initialization ---
  useEffect(() => {
    try {
      const loadedAlbums = localStorage.getItem(STORAGE_KEYS.ALBUMS);
      const loadedImages = localStorage.getItem(STORAGE_KEYS.IMAGES);
      
      if (loadedAlbums) {
        const parsedAlbums = JSON.parse(loadedAlbums);
        setAlbums(Array.isArray(parsedAlbums) ? parsedAlbums : [DEFAULT_ALBUM]);
      } else {
        setAlbums([DEFAULT_ALBUM]);
        localStorage.setItem(STORAGE_KEYS.ALBUMS, JSON.stringify([DEFAULT_ALBUM]));
      }

      if (loadedImages) {
        const parsedImages = JSON.parse(loadedImages);
        // Safety filter for corrupted data
        setSavedImages(Array.isArray(parsedImages) 
            ? parsedImages.filter(img => img && img.id && img.dataUrl) 
            : []);
      }
    } catch (e) {
      console.error("Failed to load data:", e);
      setAlbums([DEFAULT_ALBUM]);
    }
  }, []);

  // --- Helper: Async Storage ---
  // Note: We perform the UI state update optimistically, but this helper 
  // handles the actual persistence to avoid blocking the main thread.
  const persistData = (key: string, data: any) => {
    try {
        localStorage.setItem(key, JSON.stringify(data));
    } catch (e: any) {
        console.error("Storage error:", e);
        if (e.name === 'QuotaExceededError' || e.code === 22) {
            setErrorMsg("Storage full! Please delete some photos from the Gallery.");
        } else {
            setErrorMsg("Failed to save data.");
        }
        throw e; // Re-throw to let caller know
    }
  };

  // --- Actions ---
  const handleCreateAlbum = () => {
    if (!newAlbumName.trim()) return;
    
    const newAlbum: Album = {
      id: Date.now().toString(36) + Math.random().toString(36).substr(2, 5),
      name: newAlbumName.trim(),
      createdAt: Date.now()
    };
    
    const updatedAlbums = [...albums, newAlbum];
    
    try {
        persistData(STORAGE_KEYS.ALBUMS, updatedAlbums);
        setAlbums(updatedAlbums); // Only update state if persist succeeds
        
        // Reset modal state
        setNewAlbumName('');
        setIsCreatingAlbum(false);
        setSelectedSaveAlbumId(newAlbum.id);
    } catch (e) {
        // Error handled in persistData
    }
  };

  const handleSaveImage = () => {
    if (!canvasRef.current) return;

    try {
        // Reduce quality to 0.7 to save space in localStorage
        const dataUrl = canvasRef.current.toDataURL('image/jpeg', 0.7);
        
        const newImage: SavedImage = {
            id: Date.now().toString(36) + Math.random().toString(36).substr(2, 9),
            albumId: selectedSaveAlbumId,
            dataUrl: dataUrl,
            date: new Date().toLocaleDateString(),
            timestamp: Date.now(),
            width: canvasRef.current.width,
            height: canvasRef.current.height
        };

        const updatedImages = [newImage, ...savedImages];
        
        // Try saving to storage first
        persistData(STORAGE_KEYS.IMAGES, updatedImages);
        
        // If successful, update state
        setSavedImages(updatedImages);
        setShowSaveModal(false);
        setActiveTab('gallery');
        setActiveAlbumId(selectedSaveAlbumId);
        
    } catch (e) {
        // Error is handled in persistData (setting errorMsg)
        console.error("Save failed", e);
    }
  };

  const handleDownload = () => {
    if (!canvasRef.current) return;
    const link = document.createElement('a');
    link.download = `filmframe-${Date.now()}.jpg`;
    link.href = canvasRef.current.toDataURL('image/jpeg', 0.9);
    link.click();
  };

  const handleGoogleDrive = () => {
    // Simulation
    const btn = document.getElementById('gdrive-btn');
    if(btn) {
        const originalText = btn.innerText;
        btn.innerText = "Uploading...";
        setTimeout(() => {
            alert("Simulated: Image uploaded to Google Drive successfully!");
            btn.innerText = originalText;
        }, 1500);
    }
  };

  const handleDeleteAlbum = (albumId: string) => {
      if (albumId === DEFAULT_ALBUM.id) return;
      if (confirm("Are you sure? This will delete the album and all photos inside it.")) {
          const updatedAlbums = albums.filter(a => a.id !== albumId);
          const updatedImages = savedImages.filter(img => img.albumId !== albumId);
          
          try {
            persistData(STORAGE_KEYS.ALBUMS, updatedAlbums);
            persistData(STORAGE_KEYS.IMAGES, updatedImages);
            setAlbums(updatedAlbums);
            setSavedImages(updatedImages);
            if (activeAlbumId === albumId) setActiveAlbumId(null);
          } catch (e) {
            setErrorMsg("Error updating storage during delete.");
          }
      }
  };

  const handleDeleteImage = (imgId: string, e: React.MouseEvent) => {
      e.stopPropagation();
      if(confirm("Delete this photo?")) {
          const updatedImages = savedImages.filter(img => img.id !== imgId);
          try {
            persistData(STORAGE_KEYS.IMAGES, updatedImages);
            setSavedImages(updatedImages);
          } catch (e) {
             setErrorMsg("Error updating storage.");
          }
      }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files[0]) {
      // Explicitly clear loaded state to trigger visual feedback and re-render
      setLoadedImg(null);
      setIsImageLoading(true);
      
      const reader = new FileReader();
      reader.onload = (ev) => {
        if (ev.target?.result) {
            setImageSrc(ev.target.result as string);
            // Note: isImageLoading remains true until the new Image() onLoad fires
        }
      };
      reader.readAsDataURL(e.target.files[0]);
      // Critical fix: Reset value to allow re-selecting the same file
      e.target.value = '';
    }
  };

  // --- Image Loader ---
  useEffect(() => {
    if (!imageSrc) {
        setLoadedImg(null);
        setIsImageLoading(false);
        return;
    }
    
    // Ensure loading state is active when source changes
    setIsImageLoading(true);
    
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.src = imageSrc;
    img.onload = () => {
        setLoadedImg(img);
        setIsImageLoading(false);
    };
    img.onerror = () => {
        setIsImageLoading(false);
        setErrorMsg("Failed to load image");
    }
  }, [imageSrc]);

  // --- Canvas Renderer ---
  useEffect(() => {
    // If still loading, do nothing (or clear canvas if needed)
    if (!loadedImg || !canvasRef.current) return;
    
    const canvas = canvasRef.current;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    drawComposition(ctx, loadedImg, debouncedCameraModel, debouncedFilmStock, borderStyle);
    
  }, [loadedImg, debouncedCameraModel, debouncedFilmStock, borderStyle]);

  const drawComposition = (
      ctx: CanvasRenderingContext2D, 
      img: HTMLImageElement, 
      modelText: string, 
      filmText: string, 
      style: BorderStyle
  ) => {
    const canvas = ctx.canvas;
    const originalWidth = img.naturalWidth;
    const originalHeight = img.naturalHeight;
    
    // Scale down huge images to save memory and storage
    // Max 1800px is enough for mobile/web sharing and small prints
    const maxDimension = 1800;
    let scale = 1;
    if (originalWidth > maxDimension || originalHeight > maxDimension) {
        scale = maxDimension / Math.max(originalWidth, originalHeight);
    }
    
    const width = Math.floor(originalWidth * scale);
    const height = Math.floor(originalHeight * scale);

    if (style === 'white') {
        // White Border Logic - Symmetrical
        const basePadding = Math.max(width, height) * 0.05;
        
        // If there is text, we usually add more space.
        // User requested symmetry, so Top Border = Bottom Border always.
        const hasText = modelText || filmText;
        const textPaddingExtra = hasText ? basePadding * 1.5 : 0;
        
        const verticalBorder = basePadding + textPaddingExtra;
        const horizontalBorder = basePadding;

        canvas.width = width + (horizontalBorder * 2);
        canvas.height = height + (verticalBorder * 2);

        // Draw White Background
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, canvas.width, canvas.height);

        // Draw Image
        ctx.drawImage(img, horizontalBorder, verticalBorder, width, height);

        // Draw Text - Bottom Right
        if (hasText) {
            const baseFontSize = Math.max(24, width * 0.025);
            ctx.textAlign = 'right';
            ctx.textBaseline = 'bottom';
            
            const textX = canvas.width - horizontalBorder;
            // Center the text block vertically within the bottom border area
            const bottomBaseline = canvas.height - (verticalBorder / 2) + (baseFontSize / 2);

            if (filmText) {
                // Film Text - Dark, Bold, Larger
                ctx.fillStyle = '#111827'; // Dark gray/black
                ctx.font = `800 ${baseFontSize}px 'Inter', sans-serif`;
                ctx.fillText(filmText, textX, bottomBaseline);
            }
            
            if (modelText) {
                // Camera Text - Grey, Smaller (75%)
                const cameraFontSize = baseFontSize * 0.75;
                ctx.fillStyle = '#6B7280'; // Gray 500
                ctx.font = `600 ${cameraFontSize}px 'Inter', sans-serif`;
                
                // If film text exists, stack camera text on top
                const yPos = filmText ? bottomBaseline - (baseFontSize * 1.2) : bottomBaseline;
                ctx.fillText(modelText, textX, yPos);
            }
        }
    } else {
        // Film Border Logic
        const borderSize = Math.max(width, height) * 0.12;
        
        canvas.width = width + (borderSize * 1.5); 
        canvas.height = height + (borderSize * 1.5);

        // Draw Black Background
        ctx.fillStyle = '#050505';
        ctx.fillRect(0, 0, canvas.width, canvas.height);

        // Draw Image Centered
        const imgX = (canvas.width - width) / 2;
        const imgY = (canvas.height - height) / 2;
        ctx.drawImage(img, imgX, imgY, width, height);

        // Draw Film Sprockets
        ctx.fillStyle = '#FFFFFF';
        const holeWidth = borderSize * 0.15;
        const holeHeight = borderSize * 0.1;
        const holeRadius = 4;

        const drawSprockets = (yPos: number) => {
            const step = canvas.width / 16;
            for (let i = 1; i < 16; i++) {
                ctx.beginPath();
                ctx.roundRect((i * step) - (holeWidth/2), yPos, holeWidth, holeHeight, holeRadius);
                ctx.fill();
            }
        };

        drawSprockets(borderSize * 0.2);
        drawSprockets(canvas.height - (borderSize * 0.2) - holeHeight);

        // Draw Text - Film Style
        if (modelText || filmText) {
            const fontSize = Math.max(18, width * 0.02);
            ctx.font = `400 ${fontSize}px 'Courier Prime', monospace`;
            ctx.fillStyle = '#fbbf24'; // Amber-400
            ctx.textAlign = 'center';
            
            const textY = borderSize * 0.6;
            
            if (modelText) {
                ctx.fillText(modelText.toUpperCase(), canvas.width / 2, textY);
            }
            
            if (filmText) {
                 ctx.fillText(filmText.toUpperCase(), canvas.width / 2, canvas.height - (textY/1.5));
            }
            
            ctx.font = `700 ${fontSize * 1.2}px 'Courier Prime', monospace`;
            ctx.fillText("24", canvas.width * 0.1, textY);
            ctx.fillText("24A", canvas.width * 0.9, textY);
        }
    }
  };

  // --- Render Components ---

  return (
    <ErrorBoundary>
    <div className="min-h-screen bg-slate-50 text-gray-900 font-sans pb-20 relative">
      
      {/* Error Toast */}
      {errorMsg && (
          <div className="fixed top-4 left-4 right-4 z-50 flex justify-center">
              <div className="bg-red-50 text-red-700 border border-red-200 px-4 py-3 rounded-xl shadow-lg flex items-center gap-3 max-w-md animate-bounce-in">
                  <AlertCircle size={20} />
                  <span className="text-sm font-medium flex-1">{errorMsg}</span>
                  <button onClick={() => setErrorMsg(null)}><X size={18} /></button>
              </div>
          </div>
      )}

      {/* Header */}
      <header className="sticky top-0 z-10 bg-white/80 backdrop-blur-md border-b border-violet-100 px-4 py-3 flex items-center justify-between shadow-sm">
          <div className="flex items-center gap-2">
            <div className="bg-violet-600 text-white p-1.5 rounded-lg">
                <Camera size={20} />
            </div>
            <h1 className="text-xl font-bold bg-clip-text text-transparent bg-gradient-to-r from-violet-600 to-indigo-600">
                FilmFrame
            </h1>
          </div>
      </header>

      {/* Main Content */}
      <main className="p-4">
          {activeTab === 'editor' ? (
            <div className="flex flex-col items-center w-full max-w-3xl mx-auto pb-24">
              {/* Hidden Input */}
              <input ref={fileInputRef} type="file" accept="image/*" className="hidden" onChange={handleFileChange} />

              {!imageSrc ? (
                <div 
                    onClick={() => fileInputRef.current?.click()}
                    className="w-full aspect-[4/5] sm:aspect-video bg-violet-50 border-2 border-dashed border-violet-300 rounded-3xl flex flex-col items-center justify-center cursor-pointer hover:bg-violet-100 transition-all group p-6 mt-4"
                >
                  {isImageLoading ? (
                      <Loader2 size={48} className="text-violet-600 animate-spin mb-4" />
                  ) : (
                    <>
                      <div className="bg-white p-4 rounded-2xl shadow-sm mb-4 group-hover:scale-110 transition-transform duration-300">
                        <Upload size={32} className="text-violet-600" />
                      </div>
                      <p className="text-violet-900 font-bold text-lg">Tap to upload photo</p>
                      <p className="text-violet-400 text-sm mt-1">Supports JPG, PNG, HEIC</p>
                    </>
                  )}
                </div>
              ) : (
                <div className="w-full space-y-6 mt-4">
                  {/* Canvas Preview */}
                  <div className="relative w-full bg-slate-100 rounded-xl overflow-hidden shadow-inner border border-slate-200 p-2 sm:p-4 min-h-[300px] flex items-center justify-center group">
                    {/* Loading Overlay */}
                    {isImageLoading && (
                        <div className="absolute inset-0 bg-slate-100/80 z-20 flex items-center justify-center backdrop-blur-sm">
                            <Loader2 size={48} className="text-violet-600 animate-spin" />
                        </div>
                    )}
                    
                    <canvas ref={canvasRef} className="max-w-full max-h-[70vh] shadow-2xl object-contain" />
                    
                    {/* Quick Replace Button - Visible when not loading */}
                    {!isImageLoading && (
                        <div className="absolute bottom-4 right-4 z-30">
                            <button
                                onClick={() => fileInputRef.current?.click()}
                                className="bg-white/90 hover:bg-white text-violet-600 px-3 py-2 rounded-lg shadow-lg backdrop-blur-sm font-bold text-xs flex items-center gap-2 transition-all border border-violet-100"
                            >
                                <RefreshCw size={14} />
                                Replace Photo
                            </button>
                        </div>
                    )}
                  </div>

                  {/* Controls */}
                  <div className="bg-white rounded-2xl shadow-sm border border-violet-100 p-4 sm:p-6 space-y-6">
                    
                    {/* Style Toggle */}
                    <div className="flex p-1 bg-slate-100 rounded-xl">
                        <button 
                            onClick={() => setBorderStyle('white')}
                            className={`flex-1 py-2.5 px-4 rounded-lg text-sm font-bold flex items-center justify-center gap-2 transition-all ${
                                borderStyle === 'white' 
                                ? 'bg-white text-violet-600 shadow-sm' 
                                : 'text-gray-500 hover:text-gray-700'
                            }`}
                        >
                            <div className="w-4 h-4 border-2 border-current rounded-sm"></div>
                            White Border
                        </button>
                        <button 
                            onClick={() => setBorderStyle('film')}
                            className={`flex-1 py-2.5 px-4 rounded-lg text-sm font-bold flex items-center justify-center gap-2 transition-all ${
                                borderStyle === 'film' 
                                ? 'bg-black text-violet-400 shadow-sm' 
                                : 'text-gray-500 hover:text-gray-700'
                            }`}
                        >
                            <Film size={16} />
                            Film Negative
                        </button>
                    </div>

                    {/* Inputs */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <div className="space-y-2">
                            <label className="text-xs font-bold text-violet-400 uppercase tracking-wider ml-1">Camera</label>
                            <input 
                                type="text" 
                                value={cameraModel}
                                onChange={(e) => setCameraModel(e.target.value)}
                                placeholder="e.g. Mamiya 7II"
                                className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 text-gray-900 placeholder:text-gray-400 focus:outline-none focus:ring-2 focus:ring-violet-500 focus:border-transparent transition-shadow"
                            />
                        </div>
                        <div className="space-y-2">
                            <label className="text-xs font-bold text-violet-400 uppercase tracking-wider ml-1">Film Stock</label>
                            <input 
                                type="text" 
                                value={filmStock}
                                onChange={(e) => setFilmStock(e.target.value)}
                                placeholder="e.g. Portra 400"
                                className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 text-gray-900 placeholder:text-gray-400 focus:outline-none focus:ring-2 focus:ring-violet-500 focus:border-transparent transition-shadow"
                            />
                        </div>
                    </div>

                    {/* Action Buttons */}
                    <div className="grid grid-cols-2 gap-3 pt-2">
                        <button 
                            onClick={handleDownload}
                            className="flex items-center justify-center gap-2 py-3.5 px-4 bg-slate-100 text-slate-700 font-bold rounded-xl hover:bg-slate-200 transition-colors"
                        >
                            <Download size={18} />
                            Download
                        </button>
                        <button 
                            onClick={() => setShowSaveModal(true)}
                            className="flex items-center justify-center gap-2 py-3.5 px-4 bg-violet-600 text-white font-bold rounded-xl shadow-lg shadow-violet-200 hover:bg-violet-700 hover:shadow-xl hover:translate-y-[-1px] transition-all"
                        >
                            <Save size={18} />
                            Save to Gallery
                        </button>
                        <button 
                            id="gdrive-btn"
                            onClick={handleGoogleDrive}
                            className="col-span-2 flex items-center justify-center gap-2 py-3.5 px-4 bg-slate-800 text-white font-bold rounded-xl shadow-lg hover:bg-slate-900 transition-all"
                        >
                            <Share2 size={18} />
                            Save to Google Drive
                        </button>
                    </div>
                  </div>
                </div>
              )}
            </div>
          ) : (
            // Gallery View
            <div className="w-full max-w-3xl mx-auto pb-24">
                {activeAlbumId ? (
                    // Single Album View
                    <div>
                        <div className="flex items-center gap-2 mb-6">
                             <button 
                                onClick={() => setActiveAlbumId(null)}
                                className="p-2 -ml-2 text-gray-500 hover:text-gray-900 rounded-full hover:bg-gray-100"
                             >
                                <ChevronLeft />
                             </button>
                             <h2 className="text-2xl font-bold text-gray-900">
                                {albums.find(a => a.id === activeAlbumId)?.name || 'Unknown Album'}
                             </h2>
                        </div>
                        
                        <div className="grid grid-cols-2 sm:grid-cols-3 gap-4">
                            {savedImages.filter(img => img.albumId === activeAlbumId).length === 0 ? (
                                <div className="col-span-full py-12 text-center text-gray-400">
                                    <ImageIcon size={48} className="mx-auto mb-4 opacity-20" />
                                    <p>No photos in this album yet.</p>
                                </div>
                            ) : (
                                savedImages
                                    .filter(img => img.albumId === activeAlbumId)
                                    .sort((a, b) => b.timestamp - a.timestamp)
                                    .map((img) => (
                                    <div key={img.id} className="group relative aspect-square bg-gray-100 rounded-xl overflow-hidden shadow-sm border border-gray-100">
                                        <img src={img.dataUrl} className="w-full h-full object-cover" alt="Saved" />
                                        <button 
                                            onClick={(e) => handleDeleteImage(img.id, e)}
                                            className="absolute top-2 right-2 bg-white/90 text-red-500 p-1.5 rounded-lg shadow-sm backdrop-blur-sm hover:bg-white transition-all"
                                        >
                                            <Trash2 size={16} />
                                        </button>
                                    </div>
                                ))
                            )}
                        </div>
                    </div>
                ) : (
                    // Albums List View
                    <div className="space-y-6">
                        <h2 className="text-2xl font-bold text-gray-900">My Gallery</h2>
                        <div className="grid grid-cols-2 gap-4">
                            {albums.map(album => {
                                const coverImage = savedImages
                                    .filter(img => img.albumId === album.id)
                                    .sort((a, b) => b.timestamp - a.timestamp)[0];
                                const count = savedImages.filter(img => img.albumId === album.id).length;

                                return (
                                    <div 
                                        key={album.id}
                                        onClick={() => setActiveAlbumId(album.id)}
                                        className="bg-white p-3 rounded-2xl border border-gray-100 shadow-sm hover:shadow-md transition-shadow cursor-pointer group relative"
                                    >
                                        <div className="aspect-square bg-violet-50 rounded-xl overflow-hidden mb-3 relative">
                                            {coverImage ? (
                                                <img src={coverImage.dataUrl} className="w-full h-full object-cover" alt="Cover" />
                                            ) : (
                                                <div className="w-full h-full flex items-center justify-center text-violet-200">
                                                    <Folder size={48} />
                                                </div>
                                            )}
                                            
                                            {/* Delete Album Button - Always Visible */}
                                            {album.id !== DEFAULT_ALBUM.id && (
                                                <button
                                                    onClick={(e) => {
                                                        e.stopPropagation();
                                                        handleDeleteAlbum(album.id);
                                                    }}
                                                    className="absolute top-2 right-2 p-1.5 bg-white/90 text-gray-400 hover:text-red-500 rounded-lg backdrop-blur-sm transition-colors"
                                                >
                                                    <Trash2 size={14} />
                                                </button>
                                            )}
                                        </div>
                                        <h3 className="font-bold text-gray-900 truncate">{album.name}</h3>
                                        <p className="text-xs text-gray-500">{count} photos</p>
                                    </div>
                                );
                            })}
                            
                            {/* Create New Album Card */}
                            <div 
                                onClick={() => {
                                    setShowSaveModal(true); 
                                    setIsCreatingAlbum(true);
                                }}
                                className="aspect-[4/5] sm:aspect-square border-2 border-dashed border-gray-200 rounded-2xl flex flex-col items-center justify-center text-gray-400 hover:border-violet-300 hover:text-violet-500 hover:bg-violet-50 transition-colors cursor-pointer gap-2"
                            >
                                <Plus size={32} />
                                <span className="font-medium text-sm">New Album</span>
                            </div>
                        </div>
                    </div>
                )}
            </div>
          )}
      </main>

      {/* Bottom Navigation */}
      <nav className="fixed bottom-0 left-0 right-0 bg-white border-t border-gray-200 pb-safe pt-1 z-20">
        <div className="flex justify-around items-center h-16 max-w-lg mx-auto">
            <button 
                onClick={() => setActiveTab('editor')}
                className={`flex flex-col items-center justify-center w-full h-full gap-1 ${activeTab === 'editor' ? 'text-violet-600' : 'text-gray-400 hover:text-gray-600'}`}
            >
                <Edit3 size={24} className={activeTab === 'editor' ? 'fill-current opacity-20' : ''} />
                <span className="text-[10px] font-bold tracking-wide">EDITOR</span>
            </button>
            <button 
                onClick={() => setActiveTab('gallery')}
                className={`flex flex-col items-center justify-center w-full h-full gap-1 ${activeTab === 'gallery' ? 'text-violet-600' : 'text-gray-400 hover:text-gray-600'}`}
            >
                <Grid size={24} className={activeTab === 'gallery' ? 'fill-current opacity-20' : ''} />
                <span className="text-[10px] font-bold tracking-wide">GALLERY</span>
            </button>
        </div>
      </nav>

      {/* Save Modal */}
      {showSaveModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-in fade-in duration-200">
              <div className="bg-white rounded-2xl w-full max-w-sm overflow-hidden shadow-2xl">
                  <div className="px-6 py-4 border-b border-gray-100 flex justify-between items-center bg-gray-50">
                      <h3 className="font-bold text-gray-900">Save to Gallery</h3>
                      <button onClick={() => setShowSaveModal(false)} className="text-gray-400 hover:text-gray-600">
                          <X size={20} />
                      </button>
                  </div>
                  
                  <div className="p-6 space-y-4">
                      {!isCreatingAlbum ? (
                          <>
                            <div className="space-y-2">
                                <label className="text-sm font-bold text-gray-500">Select Album</label>
                                <div className="grid grid-cols-1 gap-2 max-h-40 overflow-y-auto pr-1">
                                    {albums.map(album => (
                                        <button
                                            key={album.id}
                                            onClick={() => setSelectedSaveAlbumId(album.id)}
                                            className={`flex items-center justify-between p-3 rounded-xl border transition-all ${
                                                selectedSaveAlbumId === album.id 
                                                ? 'border-violet-600 bg-violet-50 text-violet-900 ring-1 ring-violet-600' 
                                                : 'border-gray-200 hover:border-violet-300'
                                            }`}
                                        >
                                            <span className="font-medium">{album.name}</span>
                                            {selectedSaveAlbumId === album.id && <Check size={16} className="text-violet-600" />}
                                        </button>
                                    ))}
                                </div>
                            </div>
                            <button 
                                onClick={() => setIsCreatingAlbum(true)}
                                className="flex items-center gap-2 text-violet-600 font-bold text-sm hover:underline"
                            >
                                <Plus size={16} /> Create new album
                            </button>
                          </>
                      ) : (
                          <div className="space-y-3 animate-in slide-in-from-right-10">
                              <label className="text-sm font-bold text-gray-500">New Album Name</label>
                              <input 
                                  autoFocus
                                  type="text" 
                                  value={newAlbumName}
                                  onChange={(e) => setNewAlbumName(e.target.value)}
                                  placeholder="Trip to Tokyo..."
                                  className="w-full p-3 bg-gray-50 border border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-violet-500"
                              />
                              <div className="flex gap-2 pt-2">
                                  <button 
                                    onClick={() => setIsCreatingAlbum(false)}
                                    className="flex-1 py-2 text-gray-500 font-bold hover:bg-gray-100 rounded-lg"
                                  >
                                    Cancel
                                  </button>
                                  <button 
                                    onClick={handleCreateAlbum}
                                    disabled={!newAlbumName.trim()}
                                    className="flex-1 py-2 bg-violet-600 text-white font-bold rounded-lg disabled:opacity-50 shadow-md hover:bg-violet-700"
                                  >
                                    Create
                                  </button>
                              </div>
                          </div>
                      )}
                  </div>

                  {!isCreatingAlbum && (
                    <div className="p-4 border-t border-gray-100 bg-gray-50">
                        <button 
                            onClick={handleSaveImage}
                            className="w-full py-3 bg-violet-600 text-white font-bold rounded-xl shadow-lg hover:bg-violet-700 transition-colors flex items-center justify-center gap-2"
                        >
                            <Save size={18} />
                            Save Photo
                        </button>
                    </div>
                  )}
              </div>
          </div>
      )}
    </div>
    </ErrorBoundary>
  );
};

const root = createRoot(document.getElementById('root')!);
root.render(<App />);