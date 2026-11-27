/*
 * Beispiel-Szene: ein Glas-Kristall mit Ring und Staub.
 * Klick/Tap darauf lässt ihn aufleuchten und sich drehen.
 *
 * So baust du eine eigene Szene:
 *   - alles in `frame` legen (stage.frame)
 *   - Materialien: stage.mat.solid / metal / glass / glow (Farbe übergeben)
 *   - stage.accent / stage.accentHi = die Farben aus site.css
 *   - stage.onFrame((time, delta) => …)  läuft jedes Bild
 *   - stage.onClick(() => …)             Klick oder Tap auf die Szene
 *   - stage.yaw / stage.pitch            folgen Maus und Finger (-1…1)
 * Die Bühne kümmert sich um Kamera, Licht, Handy-Layout, Pausieren
 * außerhalb des Bildschirms und "weniger Bewegung"-Einstellungen.
 */
export default function scene(stage) {
  const { THREE, frame } = stage;
  stage.lights({ ambient: 0.6, key: 2.2, rim: 26 });
  stage.environment(0.8);

  const root = new THREE.Group();
  frame.add(root);
  root.add(stage.halo(stage.accent, 8, 0.2));

  // Der Kristall: Glas mit leuchtenden Kanten.
  const shape = new THREE.IcosahedronGeometry(1.15, 0);
  const crystal = new THREE.Group();
  crystal.add(new THREE.Mesh(shape, stage.mat.glass(stage.accent)));
  crystal.add(stage.edges(shape, stage.accentHi, 0.9));
  root.add(crystal);

  // Ein Metallring, der um den Kristall kreist.
  const ring = new THREE.Mesh(new THREE.TorusGeometry(1.9, 0.025, 12, 160), stage.mat.metal(stage.accentHi));
  ring.rotation.x = Math.PI * 0.42;
  root.add(ring);

  stage.dust({ count: 160, radius: 6, color: stage.accentHi, opacity: 0.45 });

  let spin = 0; // Extra-Drehung nach einem Klick, klingt langsam ab
  stage.onClick(() => {
    spin = 1;
  });

  stage.onFrame((time, delta) => {
    spin = Math.max(0, spin - delta * 0.6);
    root.rotation.y = stage.yaw * 0.6;
    root.rotation.x = stage.pitch * 0.5;
    crystal.rotation.y += delta * (0.35 + spin * 6);
    crystal.rotation.x = Math.sin(time * 0.5) * 0.25;
    crystal.scale.setScalar(1 + spin * 0.12);
    ring.rotation.z = time * 0.3;
    crystal.position.y = Math.sin(time * 0.8) * 0.08;
  });
}
