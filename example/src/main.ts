import { createApp } from 'vue'
// font bundled with the app (no dependency on system fonts) → same text in Chrome, Firefox and WebKitGTK
import '@fontsource-variable/inter'
import './style.css'
import App from './App.vue'

createApp(App).mount('#app')
