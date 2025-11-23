import { useEffect, useRef, useState, useCallback } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { Maximize, Music, Plus, Settings, X, RefreshCw, Download, Video, FileJson, Box } from 'lucide-react';
import AIArchitect from './AIArchitect';

interface ShapeData {
  pos: Float32Array;
  col: Float32Array;
  dir: Float32Array;
}

interface EngineParams {
  grid: number;
  density: number;
  thickness: number;
  baseSize: number;
  scatterPower: number;
}

const DEFAULT_PARAMS: EngineParams = {
  grid: 280,
  density: 4,
  thickness: 50.0,
  baseSize: 1.8,
  scatterPower: 70.0
};

const DEFAULT_VERTEX_SHADER = `
uniform float time;
uniform float morph;
uniform float smoothBass;
uniform float baseSize;
uniform float scatterPower;

attribute vec3 posA; attribute vec3 posB;
attribute vec3 colA; attribute vec3 colB;
attribute vec3 dir;
varying vec3 vColor;
varying float vDistanceFromCenter;

void main() {
    vec3 pos = mix(posA, posB, morph);
    vColor = mix(colA, colB, morph);
    vDistanceFromCenter = length(pos.xy) / 70.0;

    float breathCycle = sin(time * 0.8) * 0.5 + 0.5;
    float dynamicScatter = breathCycle * pow(smoothBass, 2.0) * scatterPower;
    pos += dir * dynamicScatter;

    vec4 mvPosition = modelViewMatrix * vec4(pos, 1.0);
    float pSize = baseSize * (1.0 + smoothBass * 0.4);
    gl_PointSize = pSize * (200.0 / -mvPosition.z);
    gl_Position = projectionMatrix * mvPosition;
}
`;

const DEFAULT_FRAGMENT_SHADER = `
varying vec3 vColor;
varying float vDistanceFromCenter;

void main() {
    float d = length(gl_PointCoord - vec2(0.5));
    if (d > 0.5) discard;
    
    float shapeAlpha = smoothstep(0.5, 0.3, d);
    float densityAlpha = 1.0 - smoothstep(0.0, 0.9, vDistanceFromCenter);
    densityAlpha = clamp(densityAlpha, 0.5, 1.0);

    gl_FragColor = vec4(vColor, shapeAlpha * densityAlpha); 
}
`;

export default function ParticleEngine() {
  const mountRef = useRef<HTMLDivElement>(null);
  const [thumbnails, setThumbnails] = useState<string[]>([]);
  const [activeIndex, setActiveIndex] = useState(0);
  const [isIdle, setIsIdle] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [showExport, setShowExport] = useState(false);
  const [isRegenerating, setIsRegenerating] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  
  // Parameters State
  const [params, setParams] = useState<EngineParams>(DEFAULT_PARAMS);
  const [vertexShader, setVertexShader] = useState(DEFAULT_VERTEX_SHADER);
  const [fragmentShader, setFragmentShader] = useState(DEFAULT_FRAGMENT_SHADER);
  
  // Refs
  const sceneRef = useRef<THREE.Scene | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const particleSystemRef = useRef<THREE.Points | null>(null);
  const shapesRef = useRef<ShapeData[]>([]);
  const currentIdxRef = useRef(0);
  const morphStartRef = useRef(-1);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const dataArrayRef = useRef<Uint8Array | null>(null);
  const isAudioReadyRef = useRef(false);
  const reqIdRef = useRef<number | null>(null);
  const idleTimerRef = useRef<NodeJS.Timeout | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordedChunksRef = useRef<Blob[]>([]);

  const imgInputRef = useRef<HTMLInputElement>(null);
  const audioInputRef = useRef<HTMLInputElement>(null);

  const resetIdleTimer = useCallback(() => {
    if (showSettings || showExport) {
      setIsIdle(false);
      if (idleTimerRef.current) clearTimeout(idleTimerRef.current);
      return;
    }
    setIsIdle(false);
    if (idleTimerRef.current) clearTimeout(idleTimerRef.current);
    idleTimerRef.current = setTimeout(() => setIsIdle(true), 3500);
  }, [showSettings, showExport]);

  // Update Uniforms when visual params change
  useEffect(() => {
    if (particleSystemRef.current) {
      const u = (particleSystemRef.current.material as THREE.ShaderMaterial).uniforms;
      if (u.baseSize) u.baseSize.value = params.baseSize;
      if (u.scatterPower) u.scatterPower.value = params.scatterPower;
    }
  }, [params.baseSize, params.scatterPower]);

  // Update Shaders when AI changes them
  useEffect(() => {
    if (particleSystemRef.current) {
      const mat = particleSystemRef.current.material as THREE.ShaderMaterial;
      mat.vertexShader = vertexShader;
      mat.fragmentShader = fragmentShader;
      mat.needsUpdate = true;
    }
  }, [vertexShader, fragmentShader]);

  const regenerateTimeoutRef = useRef<NodeJS.Timeout | null>(null);

  const handleParamChange = (key: keyof EngineParams, value: number) => {
    setParams(prev => ({ ...prev, [key]: value }));
    
    if (key === 'grid' || key === 'density' || key === 'thickness') {
      if (regenerateTimeoutRef.current) clearTimeout(regenerateTimeoutRef.current);
      regenerateTimeoutRef.current = setTimeout(() => {
        regenerateAllShapes({ ...params, [key]: value });
      }, 500);
    }
  };

  const handleAIUpdateParams = (newParams: Partial<EngineParams>) => {
    const updated = { ...params, ...newParams };
    setParams(updated);
    
    // Check if regeneration is needed
    if (newParams.grid || newParams.density || newParams.thickness) {
      regenerateAllShapes(updated);
    }
  };

  const handleAIUpdateShader = (shaders: { vertexShader?: string, fragmentShader?: string }) => {
    if (shaders.vertexShader) setVertexShader(shaders.vertexShader);
    if (shaders.fragmentShader) setFragmentShader(shaders.fragmentShader);
  };

  const regenerateAllShapes = async (newParams: EngineParams) => {
    setIsRegenerating(true);
    const newShapes: ShapeData[] = [];
    
    try {
      for (let i = 0; i < thumbnails.length; i++) {
        const src = thumbnails[i];
        if (!src) {
          newShapes.push(createMemoryBlockData(newParams));
        } else {
          const img = await loadImage(src);
          newShapes.push(processImgData(img, newParams));
        }
      }
      
      shapesRef.current = newShapes;
      
      if (newShapes.length > 0) {
        createSystem(newShapes[currentIdxRef.current], newParams);
      }
    } catch (e) {
      console.error("Failed to regenerate shapes", e);
    } finally {
      setIsRegenerating(false);
    }
  };

  const loadImage = (src: string): Promise<HTMLImageElement> => {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = reject;
      img.src = src;
    });
  };

  // Export Functions
  const exportJSON = () => {
    const data = {
      params,
      timestamp: new Date().toISOString(),
      version: "15.0",
      currentImage: thumbnails[activeIndex] || null
    };
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `particle-engine-project-${Date.now()}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const exportPLY = () => {
    if (!particleSystemRef.current) return;
    
    const geo = particleSystemRef.current.geometry;
    // const pos = (geo.attributes.position as THREE.BufferAttribute).array; // Not used directly
    
    const currentShape = shapesRef.current[currentIdxRef.current];
    const vertexCount = currentShape.pos.length / 3;
    
    let header = "ply\n";
    header += "format ascii 1.0\n";
    header += `element vertex ${vertexCount}\n`;
    header += "property float x\n";
    header += "property float y\n";
    header += "property float z\n";
    header += "property uchar red\n";
    header += "property uchar green\n";
    header += "property uchar blue\n";
    header += "end_header\n";

    let body = "";
    for (let i = 0; i < vertexCount; i++) {
      const x = currentShape.pos[i * 3];
      const y = currentShape.pos[i * 3 + 1];
      const z = currentShape.pos[i * 3 + 2];
      const r = Math.floor(currentShape.col[i * 3] * 255);
      const g = Math.floor(currentShape.col[i * 3 + 1] * 255);
      const b = Math.floor(currentShape.col[i * 3 + 2] * 255);
      body += `${x.toFixed(3)} ${y.toFixed(3)} ${z.toFixed(3)} ${r} ${g} ${b}\n`;
    }

    const blob = new Blob([header + body], { type: 'text/plain' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `particle-model-${Date.now()}.ply`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const toggleRecording = () => {
    if (isRecording) {
      mediaRecorderRef.current?.stop();
      setIsRecording(false);
    } else {
      const canvas = rendererRef.current?.domElement;
      if (!canvas) return;
      
      const stream = canvas.captureStream(30); 
      const mediaRecorder = new MediaRecorder(stream, { mimeType: 'video/webm;codecs=vp9' });
      
      recordedChunksRef.current = [];
      mediaRecorder.ondataavailable = (e) => {
        if (e.data.size > 0) recordedChunksRef.current.push(e.data);
      };
      
      mediaRecorder.onstop = () => {
        const blob = new Blob(recordedChunksRef.current, { type: 'video/webm' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `particle-video-${Date.now()}.webm`;
        a.click();
        URL.revokeObjectURL(url);
      };
      
      mediaRecorder.start();
      mediaRecorderRef.current = mediaRecorder;
      setIsRecording(true);
    }
  };

  // Initialize Three.js
  useEffect(() => {
    if (!mountRef.current) return;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x000000);
    sceneRef.current = scene;

    const camera = new THREE.PerspectiveCamera(50, window.innerWidth / window.innerHeight, 1, 5000);
    camera.position.set(0, 0, 180);
    cameraRef.current = camera;

    const renderer = new THREE.WebGLRenderer({ 
      antialias: true, 
      alpha: false, 
      powerPreference: "high-performance",
      preserveDrawingBuffer: true 
    });
    renderer.setSize(window.innerWidth, window.innerHeight);
    renderer.setPixelRatio(window.devicePixelRatio);
    mountRef.current.appendChild(renderer.domElement);
    rendererRef.current = renderer;

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.autoRotate = true;
    controls.autoRotateSpeed = 0.3;

    // Initial Block
    const initialData = createMemoryBlockData(DEFAULT_PARAMS);
    shapesRef.current.push(initialData);
    setThumbnails(['']); 
    createSystem(initialData, DEFAULT_PARAMS);

    const animate = () => {
      reqIdRef.current = requestAnimationFrame(animate);
      controls.update();
      
      const t = performance.now() * 0.001;
      let rawBass = 0;

      if (isAudioReadyRef.current && analyserRef.current && dataArrayRef.current) {
        analyserRef.current.getByteFrequencyData(dataArrayRef.current);
        let sum = 0;
        for(let i=0; i<30; i++) sum += dataArrayRef.current[i];
        rawBass = sum / 30 / 255.0;
      }

      if (particleSystemRef.current) {
        const u = (particleSystemRef.current.material as THREE.ShaderMaterial).uniforms;
        u.time.value = t;
        u.smoothBass.value += (rawBass - u.smoothBass.value) * 0.03;

        if (morphStartRef.current > 0) {
          let p = (t - morphStartRef.current) / 2.0;
          if (p >= 1) { p = 1; morphStartRef.current = -1; }
          u.morph.value = p < 0.5 ? 2 * p * p : -1 + (4 - 2 * p) * p;
        } else {
          u.morph.value = 0;
        }
      }

      renderer.render(scene, camera);
    };
    animate();

    const onResize = () => {
      if (cameraRef.current && rendererRef.current) {
        cameraRef.current.aspect = window.innerWidth / window.innerHeight;
        cameraRef.current.updateProjectionMatrix();
        rendererRef.current.setSize(window.innerWidth, window.innerHeight);
      }
    };
    window.addEventListener('resize', onResize);
    window.addEventListener('mousemove', resetIdleTimer);
    resetIdleTimer();

    return () => {
      if (reqIdRef.current) cancelAnimationFrame(reqIdRef.current);
      window.removeEventListener('resize', onResize);
      window.removeEventListener('mousemove', resetIdleTimer);
      if (idleTimerRef.current) clearTimeout(idleTimerRef.current);
      if (rendererRef.current && mountRef.current) {
        mountRef.current.removeChild(rendererRef.current.domElement);
        rendererRef.current.dispose();
      }
    };
  }, []);

  const createMemoryBlockData = (p: EngineParams): ShapeData => {
    const count = p.grid * p.grid * p.density;
    const pos = new Float32Array(count * 3);
    const col = new Float32Array(count * 3);
    const dir = new Float32Array(count * 3);
    for(let i=0; i<count; i++) {
        const x = (Math.random()-0.5) * 70;
        const y = (Math.random()-0.5) * 70;
        const z = (Math.random()-0.5) * 70;
        pos[i*3] = x; pos[i*3+1] = y; pos[i*3+2] = z;
        col[i*3] = 0.12; col[i*3+1] = 0.12; col[i*3+2] = 0.12; 
        dir[i*3] = x/70; dir[i*3+1] = y/70; dir[i*3+2] = z/70;
    }
    return { pos, col, dir };
  };

  const createSystem = (data: ShapeData, p: EngineParams) => {
    if (!sceneRef.current) return;
    if (particleSystemRef.current) sceneRef.current.remove(particleSystemRef.current);

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(data.pos, 3));
    geo.setAttribute('posA', new THREE.BufferAttribute(data.pos, 3));
    geo.setAttribute('posB', new THREE.BufferAttribute(data.pos, 3));
    geo.setAttribute('colA', new THREE.BufferAttribute(data.col, 3));
    geo.setAttribute('colB', new THREE.BufferAttribute(data.col, 3));
    geo.setAttribute('dir', new THREE.BufferAttribute(data.dir, 3));

    const mat = new THREE.ShaderMaterial({
        uniforms: {
            time: { value: 0 },
            morph: { value: 0 },
            smoothBass: { value: 0 },
            baseSize: { value: p.baseSize },
            scatterPower: { value: p.scatterPower }
        },
        blending: THREE.NormalBlending,
        depthTest: true, 
        transparent: true,
        vertexShader: vertexShader, // Use state
        fragmentShader: fragmentShader // Use state
    });

    const system = new THREE.Points(geo, mat);
    particleSystemRef.current = system;
    sceneRef.current.add(system);
  };

  const switchShape = (idx: number) => {
    if (idx === currentIdxRef.current || !particleSystemRef.current) return;
    
    const geo = particleSystemRef.current.geometry;
    const currentData = shapesRef.current[currentIdxRef.current];
    const targetData = shapesRef.current[idx];

    if (currentData.pos.length !== targetData.pos.length) {
      createSystem(targetData, params);
      currentIdxRef.current = idx;
      setActiveIndex(idx);
      return;
    }

    (geo.attributes.posA as THREE.BufferAttribute).array.set(currentData.pos);
    (geo.attributes.colA as THREE.BufferAttribute).array.set(currentData.col);
    (geo.attributes.posB as THREE.BufferAttribute).array.set(targetData.pos);
    (geo.attributes.colB as THREE.BufferAttribute).array.set(targetData.col);
    
    geo.attributes.posA.needsUpdate = true;
    geo.attributes.colA.needsUpdate = true;
    geo.attributes.posB.needsUpdate = true;
    geo.attributes.colB.needsUpdate = true;

    currentIdxRef.current = idx;
    setActiveIndex(idx);
    morphStartRef.current = performance.now() * 0.001;
  };

  const processImgData = (img: HTMLImageElement, p: EngineParams): ShapeData => {
    const cvs = document.createElement('canvas');
    cvs.width = p.grid; cvs.height = p.grid;
    const ctx = cvs.getContext('2d');
    if (!ctx) throw new Error("Canvas context not available");
    
    ctx.clearRect(0, 0, p.grid, p.grid);
    ctx.drawImage(img, 0, 0, p.grid, p.grid);
    const imgData = ctx.getImageData(0, 0, p.grid, p.grid).data;

    const count = p.grid * p.grid * p.density;
    const pos = new Float32Array(count * 3);
    const col = new Float32Array(count * 3);
    const dir = new Float32Array(count * 3);

    let pIdx = 0; 

    for(let i=0; i<p.grid*p.grid; i++) {
        let r = imgData[i*4]/255;
        let g = imgData[i*4+1]/255;
        let b = imgData[i*4+2]/255;
        const a = imgData[i*4+3]/255;

        let brightness = (r+g+b)/3;
        let thicknessFactor = 0;
        let isValidPixel = false;

        if (a > 0.1) {
            isValidPixel = true;
            const x_norm = ((i % p.grid) / p.grid - 0.5) * 2.0;
            const y_norm = -(Math.floor(i / p.grid) / p.grid - 0.5) * 2.0;
            const distFromCenter = Math.sqrt(x_norm*x_norm + y_norm*y_norm);
            const centerWeight = Math.max(0, 1.0 - distFromCenter * 0.7);
            thicknessFactor = (centerWeight * 0.7 + 0.3) * brightness * a; 
        }

        const baseX = ((i % p.grid) / p.grid - 0.5) * 100;
        const baseY = -(Math.floor(i / p.grid) / p.grid - 0.5) * 100;
        const surfaceZ = brightness * 25; 
        const pixelMaxThickness = thicknessFactor * p.thickness;

        for (let j = 0; j < p.density; j++) {
            let finalZ, finalR, finalG, finalB;

            if (isValidPixel) {
                const randomDepthFactor = Math.random(); 
                finalZ = surfaceZ - (randomDepthFactor * pixelMaxThickness);
                finalR = r; finalG = g; finalB = b;
            } else {
                finalZ = 0;
                finalR = 0; finalG = 0; finalB = 0;
            }

            pos[pIdx*3] = baseX; pos[pIdx*3+1] = baseY; pos[pIdx*3+2] = finalZ;
            col[pIdx*3] = finalR; col[pIdx*3+1] = finalG; col[pIdx*3+2] = finalB;

            const dx = baseX + (Math.random()-0.5)*10; 
            const dy = baseY + (Math.random()-0.5)*10; 
            const dz = finalZ + 60;
            const len = Math.sqrt(dx*dx + dy*dy + dz*dz);
            dir[pIdx*3] = dx/len; dir[pIdx*3+1] = dy/len; dir[pIdx*3+2] = dz/len;
            
            pIdx++;
        }
    }
    return { pos, col, dir };
  };

  const handleImg = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if(!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
        const img = new Image();
        img.onload = () => {
            document.body.style.cursor = 'wait';
            setTimeout(() => {
                const data = processImgData(img, params);
                shapesRef.current.push(data);
                setThumbnails(prev => [...prev, img.src]);
                switchShape(shapesRef.current.length - 1);
                document.body.style.cursor = 'default';
            }, 50);
        };
        img.src = ev.target?.result as string;
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handleAudio = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if(!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
        const AC = window.AudioContext || (window as any).webkitAudioContext;
        const ctx = new AC();
        audioCtxRef.current = ctx;
        
        ctx.decodeAudioData(ev.target?.result as ArrayBuffer, (buf) => {
            const src = ctx.createBufferSource();
            src.buffer = buf; 
            src.loop = true;
            
            const analyser = ctx.createAnalyser();
            analyser.fftSize = 512; 
            analyserRef.current = analyser;
            
            dataArrayRef.current = new Uint8Array(analyser.frequencyBinCount);
            src.connect(analyser); 
            analyser.connect(ctx.destination);
            src.start(0);
            isAudioReadyRef.current = true;
        });
    };
    reader.readAsArrayBuffer(file);
  };

  const toggleFullScreen = () => {
    if (!document.fullscreenElement) document.documentElement.requestFullscreen();
    else if (document.exitFullscreen) document.exitFullscreen();
  };

  return (
    <div className="relative w-full h-screen overflow-hidden bg-black text-gray-300 font-mono">
      <div ref={mountRef} className="absolute inset-0 z-0" />
      
      {/* AI Architect */}
      <AIArchitect 
        onUpdateParams={handleAIUpdateParams}
        onUpdateShader={handleAIUpdateShader}
        currentParams={params}
      />

      {/* Settings Panel */}
      <div 
        className={`
          absolute top-0 right-0 h-full w-80 bg-[#08080a]/95 border-l border-[#333] 
          backdrop-blur-md z-[60] p-6 transform transition-transform duration-300 ease-in-out
          flex flex-col gap-6 overflow-y-auto
          ${showSettings ? 'translate-x-0' : 'translate-x-full'}
        `}
      >
        <div className="flex justify-between items-center border-b border-[#333] pb-4">
          <h2 className="text-white font-bold tracking-wider">引擎设置</h2>
          <button onClick={() => setShowSettings(false)} className="text-[#aaa] hover:text-white">
            <X size={20} />
          </button>
        </div>

        {/* Visual Params */}
        <div className="space-y-4">
          <h3 className="text-[#00ff88] text-xs font-bold uppercase tracking-widest">视觉参数</h3>
          
          <div className="space-y-2">
            <div className="flex justify-between text-xs">
              <span>粒子大小</span>
              <span>{params.baseSize.toFixed(1)}</span>
            </div>
            <input 
              type="range" min="0.1" max="5.0" step="0.1"
              value={params.baseSize}
              onChange={(e) => handleParamChange('baseSize', parseFloat(e.target.value))}
              className="w-full accent-[#00ff88] h-1 bg-[#333] rounded-lg appearance-none cursor-pointer"
            />
          </div>

          <div className="space-y-2">
            <div className="flex justify-between text-xs">
              <span>扩散强度</span>
              <span>{params.scatterPower.toFixed(0)}</span>
            </div>
            <input 
              type="range" min="0" max="200" step="1"
              value={params.scatterPower}
              onChange={(e) => handleParamChange('scatterPower', parseFloat(e.target.value))}
              className="w-full accent-[#00ff88] h-1 bg-[#333] rounded-lg appearance-none cursor-pointer"
            />
          </div>
        </div>

        {/* Generation Params */}
        <div className="space-y-4 pt-4 border-t border-[#333]">
          <div className="flex items-center justify-between">
            <h3 className="text-[#ff0088] text-xs font-bold uppercase tracking-widest">生成参数</h3>
            {isRegenerating && <RefreshCw size={14} className="animate-spin text-[#ff0088]" />}
          </div>
          <p className="text-[10px] text-[#666]">修改这些参数将重新生成所有模型。</p>
          
          <div className="space-y-2">
            <div className="flex justify-between text-xs">
              <span>网格分辨率</span>
              <span>{params.grid}px</span>
            </div>
            <input 
              type="range" min="100" max="400" step="10"
              value={params.grid}
              onChange={(e) => handleParamChange('grid', parseInt(e.target.value))}
              className="w-full accent-[#ff0088] h-1 bg-[#333] rounded-lg appearance-none cursor-pointer"
            />
          </div>

          <div className="space-y-2">
            <div className="flex justify-between text-xs">
              <span>密度倍增</span>
              <span>x{params.density}</span>
            </div>
            <input 
              type="range" min="1" max="10" step="1"
              value={params.density}
              onChange={(e) => handleParamChange('density', parseInt(e.target.value))}
              className="w-full accent-[#ff0088] h-1 bg-[#333] rounded-lg appearance-none cursor-pointer"
            />
          </div>

          <div className="space-y-2">
            <div className="flex justify-between text-xs">
              <span>最大厚度</span>
              <span>{params.thickness.toFixed(0)}</span>
            </div>
            <input 
              type="range" min="10" max="150" step="5"
              value={params.thickness}
              onChange={(e) => handleParamChange('thickness', parseFloat(e.target.value))}
              className="w-full accent-[#ff0088] h-1 bg-[#333] rounded-lg appearance-none cursor-pointer"
            />
          </div>
        </div>
      </div>

      {/* Export Panel */}
      <div 
        className={`
          absolute top-0 right-0 h-full w-80 bg-[#08080a]/95 border-l border-[#333] 
          backdrop-blur-md z-[60] p-6 transform transition-transform duration-300 ease-in-out
          flex flex-col gap-6 overflow-y-auto
          ${showExport ? 'translate-x-0' : 'translate-x-full'}
        `}
      >
        <div className="flex justify-between items-center border-b border-[#333] pb-4">
          <h2 className="text-white font-bold tracking-wider">导出工程</h2>
          <button onClick={() => setShowExport(false)} className="text-[#aaa] hover:text-white">
            <X size={20} />
          </button>
        </div>

        <div className="space-y-4">
          <button 
            onClick={exportJSON}
            className="w-full py-4 px-4 bg-[#1a1a1a] border border-[#444] text-[#aaa] rounded-lg hover:bg-[#333] hover:text-white hover:border-[#00ff88] transition-all flex items-center gap-4 group"
          >
            <div className="p-2 bg-[#222] rounded group-hover:bg-[#00ff88] group-hover:text-black transition-colors">
              <FileJson size={24} />
            </div>
            <div className="text-left">
              <div className="text-sm font-bold text-white">工程文件 (.json)</div>
              <div className="text-[10px] text-[#666]">包含当前参数配置和图片源</div>
            </div>
          </button>

          <button 
            onClick={exportPLY}
            className="w-full py-4 px-4 bg-[#1a1a1a] border border-[#444] text-[#aaa] rounded-lg hover:bg-[#333] hover:text-white hover:border-[#00ff88] transition-all flex items-center gap-4 group"
          >
            <div className="p-2 bg-[#222] rounded group-hover:bg-[#00ff88] group-hover:text-black transition-colors">
              <Box size={24} />
            </div>
            <div className="text-left">
              <div className="text-sm font-bold text-white">3D 模型 (.ply)</div>
              <div className="text-[10px] text-[#666]">导出当前粒子点云模型</div>
            </div>
          </button>

          <button 
            onClick={toggleRecording}
            className={`w-full py-4 px-4 border rounded-lg transition-all flex items-center gap-4 group ${isRecording ? 'bg-[#331111] border-[#ff0000] text-white' : 'bg-[#1a1a1a] border-[#444] text-[#aaa] hover:bg-[#333] hover:text-white hover:border-[#ff0088]'}`}
          >
            <div className={`p-2 rounded transition-colors ${isRecording ? 'bg-[#ff0000] text-white animate-pulse' : 'bg-[#222] group-hover:bg-[#ff0088] group-hover:text-white'}`}>
              <Video size={24} />
            </div>
            <div className="text-left">
              <div className="text-sm font-bold text-white">{isRecording ? '停止录制' : '录制视频 (.webm)'}</div>
              <div className="text-[10px] text-[#666]">{isRecording ? '点击停止并保存' : '录制当前屏幕动画'}</div>
            </div>
          </button>
        </div>
      </div>

      {/* Control Panel */}
      <div 
        className={`
          absolute bottom-8 left-1/2 -translate-x-1/2 
          w-[90%] max-w-[520px] p-5 
          bg-[#08080a]/95 border border-[#333] rounded-xl 
          flex flex-col gap-4 
          shadow-[0_30px_80px_rgba(0,0,0,0.95)] backdrop-blur-md z-50
          transition-all duration-800 ease-in-out
          ${isIdle && !showSettings && !showExport ? 'opacity-0 translate-y-10 pointer-events-none' : 'opacity-100 translate-y-0'}
        `}
      >
        {/* Header */}
        <div className="flex justify-between items-center border-b border-[#333] pb-2.5">
          <span className="text-sm font-bold text-white tracking-[2px] truncate mr-2">
            PARTICLE ENGINE V15
          </span>
          <div className="flex gap-2">
            <button 
              onClick={() => { setShowExport(!showExport); setShowSettings(false); }}
              className={`flex items-center justify-center w-[30px] h-[30px] rounded bg-transparent border transition-colors ${showExport ? 'bg-white text-black border-white' : 'border-[#555] text-white hover:bg-white hover:text-black'}`}
              title="导出"
            >
              <Download size={16} />
            </button>
            <button 
              onClick={() => { setShowSettings(!showSettings); setShowExport(false); }}
              className={`flex items-center justify-center w-[30px] h-[30px] rounded bg-transparent border transition-colors ${showSettings ? 'bg-white text-black border-white' : 'border-[#555] text-white hover:bg-white hover:text-black'}`}
              title="设置"
            >
              <Settings size={16} />
            </button>
            <button 
              onClick={toggleFullScreen}
              className="flex items-center justify-center w-[30px] h-[30px] rounded bg-transparent border border-[#555] text-white hover:bg-white hover:text-black transition-colors"
              title="全屏模式"
            >
              <Maximize size={16} />
            </button>
          </div>
        </div>

        {/* Buttons */}
        <div className="flex gap-2.5">
          <button 
            onClick={() => imgInputRef.current?.click()}
            className="flex-1 py-3 px-2 bg-[#1a1a1a] border border-[#444] text-[#aaa] rounded-md text-xs hover:bg-[#333] hover:text-white hover:border-[#888] transition-all flex items-center justify-center gap-2"
          >
            <Plus size={14} /> 添加透明PNG
          </button>
          <button 
            onClick={() => audioInputRef.current?.click()}
            className="flex-1 py-3 px-2 bg-[#1a1a1a] border border-[#444] text-[#aaa] rounded-md text-xs hover:bg-[#333] hover:text-white hover:border-[#888] transition-all flex items-center justify-center gap-2"
          >
            <Music size={14} /> 加载音乐
          </button>
        </div>

        {/* Thumbnails */}
        <div className="flex gap-2 overflow-x-auto p-0.5 scrollbar-hide">
          {thumbnails.map((src, idx) => (
            <div 
              key={idx}
              onClick={() => switchShape(idx)}
              className={`
                w-12 h-12 flex-shrink-0 border-2 rounded cursor-pointer transition-all duration-300
                bg-[#111] relative overflow-hidden
                ${activeIndex === idx 
                  ? 'border-[#00ff88] opacity-100 scale-105' 
                  : 'border-[#333] opacity-80 hover:opacity-100'}
              `}
              style={{
                backgroundImage: `
                  linear-gradient(45deg, #222 25%, transparent 25%), 
                  linear-gradient(-45deg, #222 25%, transparent 25%), 
                  linear-gradient(45deg, transparent 75%, #222 75%), 
                  linear-gradient(-45deg, transparent 75%, #222 75%)
                `,
                backgroundSize: '10px 10px',
                backgroundPosition: '0 0, 0 5px, 5px -5px, -5px 0px'
              }}
            >
              {src ? (
                <img src={src} alt={`Shape ${idx}`} className="w-full h-full object-contain" />
              ) : (
                <div className="w-full h-full flex items-center justify-center text-[#333]">
                  <div className="w-2 h-2 bg-[#333] rounded-full" />
                </div>
              )}
            </div>
          ))}
        </div>

        {/* Footer Text */}
        <div className="text-[10px] text-[#666] text-center mt-1">
          消除分层切片感 | 连续体素填充 | 整体建模质感
        </div>
      </div>

      {/* Hidden Inputs */}
      <input 
        ref={imgInputRef}
        type="file" 
        accept="image/*" 
        className="hidden" 
        onChange={handleImg}
      />
      <input 
        ref={audioInputRef}
        type="file" 
        accept="audio/*" 
        className="hidden" 
        onChange={handleAudio}
      />
    </div>
  );
}
