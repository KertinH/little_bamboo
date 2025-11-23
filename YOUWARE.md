# YOUWARE - Particle Engine V15

This project is a React-based implementation of the "Particle Engine V15 - Continuous Volume", originally a standalone HTML/Three.js application. It features a sophisticated particle system that generates 3D volumetric shapes from 2D images and reacts to audio input.

## Project Overview

- **Core Technology**: React 18, Three.js, Tailwind CSS, AI SDK, Vite PWA
- **Visual Engine**: Custom Three.js particle system with shader-based morphing and audio reactivity
- **UI/UX**: Responsive interface built with Tailwind CSS, supporting both desktop and mobile devices
- **Platform**: Progressive Web App (PWA) support for native-like installation

## Key Features

### 1. Volumetric Particle Rendering
- **Continuous Voxel Generation**: Converts 2D images into 3D volumetric particle clouds using a density multiplier algorithm.
- **Shader-Based Effects**: Custom vertex and fragment shaders handle particle movement, morphing, and visual style (soft edges, depth fading).
- **Dynamic Morphing**: Smooth transitions between different loaded shapes.

### 2. Audio Visualization
- **Real-time Analysis**: Uses Web Audio API to analyze frequency data.
- **Particle Reactivity**: Particles pulse and scatter based on bass frequencies.

### 3. AI Architect (New!)
- **Embedded AI Assistant**: A built-in AI Architect (powered by DeepSeek-V3) that can control the engine.
- **Natural Language Control**: Users can ask the AI to "make particles bigger", "increase density", etc.
- **Dynamic Shader Rewriting**: The AI can rewrite the GLSL vertex and fragment shaders in real-time to create completely new visual effects (e.g., "add a swirl effect", "make it look like fire") without code changes.

### 4. Interactive Controls
- **Real-time Visual Adjustment**: Adjust particle size and scatter power instantly via the settings panel.
- **Generation Parameters**: Modify grid resolution, density multiplier, and max thickness. The engine automatically regenerates all loaded models when these parameters change.
- **Responsive UI**: Settings panel slides out from the side, optimized for both desktop and mobile.

### 5. Professional Export
- **Project Files (.json)**: Export current configuration and image source for backup or sharing.
- **3D Models (.ply)**: Export the generated particle cloud as a standard PLY file, compatible with professional 3D software (Blender, MeshLab, etc.).
- **Video Recording (.webm)**: Record high-quality video of the particle animation directly from the browser.

### 6. Responsive Design & PWA
- **Adaptive UI**: The control panel automatically adjusts to screen width (max 520px on desktop, 90% width on mobile).
- **Touch Friendly**: Large touch targets for mobile interaction.
- **Immersive Experience**: Full-screen support and auto-hiding UI when idle.
- **Installable**: Can be installed to home screen via browser (Add to Home Screen) for a native app experience.

## Architecture

### High-Level Structure
The application is built as a Single Page Application (SPA) using React.
- **Entry Point**: `src/main.tsx` mounts the `App` component.
- **Main Layout**: `src/App.tsx` renders the full-screen `ParticleEngine`.
- **Core Logic**: `src/components/ParticleEngine.tsx` is the monolithic core that bridges React state with the imperative Three.js animation loop.
- **AI Layer**: `src/components/AIArchitect.tsx` provides the conversational interface and acts as a controller, dispatching commands to `ParticleEngine`.

### Components Detail
- **`src/components/ParticleEngine.tsx`**:
  - **Three.js Integration**: Uses `useRef` to hold the `THREE.Scene`, `THREE.WebGLRenderer`, and `THREE.Points` instances. This bypasses React's render cycle for the high-frequency animation loop (60fps).
  - **Shader Management**: Stores GLSL code in React state (`vertexShader`, `fragmentShader`). When updated (by AI), it triggers a material update in the Three.js system.
  - **Data Processing**: The `processImgData` function runs on the main thread (could be moved to a Worker for optimization) to convert image pixel data into 3D coordinates.
- **`src/components/AIArchitect.tsx`**:
  - **AI SDK**: Uses `generateText` with `tool` definitions (`updateParams`, `updateShader`).
  - **Configuration**: Reads model and prompt settings from `yw_manifest.json`.

### State Management
- **React State**: Used for UI visibility (`showSettings`, `showExport`), user preferences (`params`), and application mode (`isRecording`, `isIdle`).
- **Refs**: Used for high-performance mutable data:
  - `particleSystemRef`: The actual 3D object.
  - `shapesRef`: Array of pre-calculated particle data for each loaded image.
  - `analyserRef`: Web Audio API node for real-time frequency data.

## Development

### Commands
- **Install dependencies**: `npm install`
- **Start development server**: `npm run dev`
- **Build for production**: `npm run build`
- **Preview production build**: `npm run preview`

### Configuration
- **AI Settings**: `yw_manifest.json` contains the system prompt and model configuration for the AI Architect.
- **Tailwind**: `tailwind.config.js` handles the styling configuration.
- **Vite**: `vite.config.ts` manages the build process and plugins, including PWA configuration.

## Tech Stack
- **Frontend**: React 18, TypeScript, Vite
- **3D Graphics**: Three.js, GLSL Shaders
- **AI**: Vercel AI SDK, DeepSeek-V3
- **Styling**: Tailwind CSS, Lucide React (Icons)
- **Audio**: Web Audio API
- **PWA**: vite-plugin-pwa

## Deployment

### PWA Requirements
To enable the "Install to Home Screen" feature on mobile devices:
1. **HTTPS is Mandatory**: Service Workers only run in secure contexts (HTTPS) or localhost.
2. **Static Hosting**: The application is a static site. You only need to serve the `dist` folder.

### Recommended Hosting
- **Vercel / Netlify**: Easiest setup. Connect your repository or upload the `dist` folder. They provide HTTPS automatically.
- **GitHub Pages**: Deploy the `dist` folder to a `gh-pages` branch.
- **Nginx / Apache**: Serve the `dist` folder. Ensure you have an SSL certificate configured (e.g., via Let's Encrypt).

### Build Command
```bash
npm run build
# Output will be in the dist/ directory
```
