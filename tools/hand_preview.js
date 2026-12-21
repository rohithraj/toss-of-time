import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

// URL params: ?thumb=<radians>  &cam=x,y,z  &target=x,y,z  &fov=deg
const params = new URLSearchParams(location.search);
const thumbAngle = parseFloat(params.get('thumb') || '0');
const vec = (s, d) => (s ? new THREE.Vector3(...s.split(',').map(Number)) : d);
const camPos = vec(params.get('cam'), new THREE.Vector3(0, 0.6, 9));
const camTarget = vec(params.get('target'), new THREE.Vector3(0, 0.4, 0));

const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(window.devicePixelRatio);
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.toneMapping = THREE.NeutralToneMapping;
renderer.toneMappingExposure = 0.9;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
document.body.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color('#F2F1EE');
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = 0.5;

const key = new THREE.DirectionalLight(0xffffff, 2.2);
key.position.set(-4, 6, 5);
key.castShadow = true;
key.shadow.mapSize.set(2048, 2048);
key.shadow.radius = 6;
key.shadow.bias = -0.0005;
key.shadow.normalBias = 0.02;
Object.assign(key.shadow.camera, { left: -4, right: 4, top: 4, bottom: -6, near: 0.5, far: 20 });
scene.add(key);

const camera = new THREE.PerspectiveCamera(
  parseFloat(params.get('fov') || '30'),
  window.innerWidth / window.innerHeight,
  0.1,
  100,
);
camera.position.copy(camPos);
camera.lookAt(camTarget);

const coinMat = new THREE.MeshStandardMaterial({ color: '#c9a45c', metalness: 1, roughness: 0.32 });
const coinGeo = new THREE.CylinderGeometry(0.5, 0.5, 0.06, 96);
coinGeo.rotateX(Math.PI / 2); // cylinder axis -> local +Z (face normal)

new GLTFLoader().load('/models/hand.glb', (gltf) => {
  const root = gltf.scene;
  root.traverse((o) => {
    if (o.isMesh) {
      o.castShadow = true;
      o.receiveShadow = true;
    }
  });
  const thumb = root.getObjectByName('thumb');
  const coinRest = root.getObjectByName('coinRest');
  const extras = gltf.scene.userData?.tossOfTime || gltf.parser.json.extras?.tossOfTime;
  if (thumb && thumbAngle) {
    const ax = extras?.thumb?.flickAxis || [0, 0, 1];
    thumb.quaternion.multiply(
      new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(...ax).normalize(), thumbAngle),
    );
  }
  if (coinRest) {
    const coin = new THREE.Mesh(coinGeo, coinMat);
    coin.castShadow = true;
    coinRest.add(coin);
  }
  scene.add(root);
  renderer.render(scene, camera);
  document.body.dataset.ready = '1';
});

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.render(scene, camera);
});
