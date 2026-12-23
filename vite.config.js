/** `base` is relative so the built site works at any address, including a folder such as /sarab/. */
export default { base: './', server: { port: 5178, strictPort: true }, preview: { port: 5178 }, build: { chunkSizeWarningLimit: 1200 } };
