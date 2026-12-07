// G0848 boot sequence. The full instrument bootstrap is wired in a later milestone.
const boot = document.getElementById("boot-screen");
if (boot) {
  boot.dataset.ready = "true";
}

console.info("G0848 // Kinetic Spectroscope booting");
