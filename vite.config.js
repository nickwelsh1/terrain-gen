import { defineConfig } from "vite";

export default defineConfig({
    server: {
        open: "/webgpu.html",
    },
    build: {
        rollupOptions: {
            input: {
                main: "index.html",
                mountainHeightmap: "mountain-heightmap.html",
                webgpu: "webgpu.html",
                erodemountains: "erodemountains.html",
                dunes: "dunes.html",
                color: "color.html",
                colors: "colors.html",
                colours: "colours.html",
                noisegallery: "noisegallery.html",
                terrain: "examples/tempterrain.html",
            },
        },
    },
});
