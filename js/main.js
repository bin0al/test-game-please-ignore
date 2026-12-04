// Placeholder scene: proves the import map, Three.js CDN load and relative paths work.
import * as THREE from 'three';

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
document.body.appendChild(renderer.domElement);

const scene = new THREE.Scene();
const bg = new THREE.Color(0x1b1d24);
scene.background = bg;
scene.fog = new THREE.Fog(bg, 10, 30);

const camera = new THREE.PerspectiveCamera(50, window.innerWidth / window.innerHeight, 0.1, 100);
camera.position.set(0, 9, 9);
camera.lookAt(0, 0, 0);

scene.add(new THREE.HemisphereLight(0xffffff, 0x404050, 1.2));
const sun = new THREE.DirectionalLight(0xffffff, 1.5);
sun.position.set(4, 10, 6);
scene.add(sun);

// Ground
const ground = new THREE.Mesh(
  new THREE.PlaneGeometry(60, 60),
  new THREE.MeshLambertMaterial({ color: 0x3a3f4b })
);
ground.rotation.x = -Math.PI / 2;
scene.add(ground);

// One floating enemy shape with a fake shadow
const enemy = new THREE.Mesh(
  new THREE.OctahedronGeometry(0.8),
  new THREE.MeshStandardMaterial({ color: 0xe0604a, flatShading: true })
);
scene.add(enemy);

const shadow = new THREE.Mesh(
  new THREE.CircleGeometry(0.7, 24),
  new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.35 })
);
shadow.rotation.x = -Math.PI / 2;
shadow.position.y = 0.01;
scene.add(shadow);

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

const clock = new THREE.Clock();
renderer.setAnimationLoop(() => {
  const t = clock.getElapsedTime();
  enemy.position.y = 1.2 + Math.sin(t * 2) * 0.25;
  enemy.rotation.y = t;
  enemy.rotation.x = t * 0.5;
  shadow.scale.setScalar(1 - (enemy.position.y - 1.2) * 0.5);
  renderer.render(scene, camera);
});
