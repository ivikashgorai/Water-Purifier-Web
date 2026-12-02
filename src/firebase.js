import { initializeApp } from "firebase/app";
import { getFirestore } from "firebase/firestore";

const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY || "AIzaSyD31yNd9osSvCPd5xYphS_iYk6n-6-uPG0",
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN || "water-purifier-da686.firebaseapp.com",
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID || "water-purifier-da686",
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET || "water-purifier-da686.firebasestorage.app",
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID || "536201859500",
  appId: import.meta.env.VITE_FIREBASE_APP_ID || "1:536201859500:web:4248becbb3d58486416a09",
};

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app);
