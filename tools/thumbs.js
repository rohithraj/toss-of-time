import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { createCoin, disposeCoin } from '../src/coin.js';
import { COINS } from '../src/data/index.js';

// Renders every coin (both faces) face-on with a hint of tilt, on a transparent background.
// window.renderThumb(id, face) -> dataURL (PNG)
const canvas = document.getElementById('c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(1);
renderer.setSize(512, 512, false);
renderer.setClearColor(0x000000, 0);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.NeutralToneMapping;
renderer.toneMappingExposure = 1.05;
const scene = new THREE.Scene();
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.035).texture;
scene.environmentIntensity = 0.95;
const key = new THREE.DirectionalLight(0xfff6ea, 1.5);
key.position.set(-2.4, 4.2, 4.0);
scene.add(key);
const rim = new THREE.DirectionalLight(0xe9f0ff, 0.55);
rim.position.set(3, 1.5, -2);
scene.add(rim);
const fill = new THREE.DirectionalLight(0xf8f2e8, 0.35);
fill.position.set(2.2, -1.8, 3.2);
scene.add(fill);
const camera = new THREE.PerspectiveCamera(16, 1, 0.1, 50);
camera.position.set(0, 0, 3.95);
camera.lookAt(0, 0, 0);

window.renderThumb = async (id, face = 'obv') => {
  const def = COINS.find((c) => c.id === id);
  const g = await createCoin(def, renderer);
  const pivot = new THREE.Group();
  pivot.add(g);
  // a whisper of tilt so the rim catches light, like a museum photo
  pivot.rotation.set(-0.16, face === 'rev' ? Math.PI + 0.1 : -0.1, 0);
  scene.add(pivot);
  renderer.render(scene, camera);
  const url = canvas.toDataURL('image/png');
  scene.remove(pivot);
  disposeCoin(g);
  return url;
};
window.ids = COINS.map((c) => c.id);
window.ready = true;
