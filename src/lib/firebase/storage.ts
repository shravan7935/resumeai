import {
  getStorage,
  ref,
  uploadBytes,
  getDownloadURL,
  deleteObject,
  FirebaseStorage,
} from 'firebase/storage';
import { app, firebaseConfig } from './config';

// Initialize Firebase Storage
export const storage: FirebaseStorage = firebaseConfig.storageBucket
  ? getStorage(app, `gs://${firebaseConfig.storageBucket}`)
  : getStorage(app);

export { ref, uploadBytes, getDownloadURL, deleteObject };
export default storage;
