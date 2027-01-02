import { TestBed, type ComponentFixture } from '@angular/core/testing';

const mountedFixtures = new Map<ComponentFixture<unknown>, boolean>();

function isFixtureDestroyed(fixture: ComponentFixture<unknown>): boolean {
  const hostView = fixture.componentRef?.hostView as { destroyed?: boolean } | undefined;
  return Boolean(hostView?.destroyed);
}

function safeTestBedTick(): void {
  try {
    TestBed.tick();
  } catch {
    // Allow standalone DOM usage outside an active TestBed.
  }
}

export function registerMountedFixture(
  fixture: ComponentFixture<unknown>,
  autoDetectChanges = true,
): void {
  mountedFixtures.set(fixture, autoDetectChanges);
  fixture.componentRef.onDestroy(() => {
    mountedFixtures.delete(fixture);
  });
}

export function detectChangesForMountedFixtures(): void {
  if (mountedFixtures.size === 0) {
    safeTestBedTick();
    return;
  }

  for (const [fixture, autoDetectChanges] of Array.from(mountedFixtures.entries())) {
    if (isFixtureDestroyed(fixture)) {
      mountedFixtures.delete(fixture);
      continue;
    }
    if (autoDetectChanges) {
      fixture.detectChanges();
    }
  }
}

export function defaultEventWrapper<T>(callback: () => T): T {
  const result = callback();
  detectChangesForMountedFixtures();
  return result;
}
