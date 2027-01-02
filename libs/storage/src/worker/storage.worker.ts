/// <reference lib="webworker" />
import {
  attachStorageWorker,
  withWorkerCrypto,
  withWorkerToon,
} from '@angular-helpers/storage/worker';

attachStorageWorker(withWorkerCrypto(), withWorkerToon());
