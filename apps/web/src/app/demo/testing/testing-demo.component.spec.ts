import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import { TestingDemoComponent } from './testing-demo.component';

describe('TestingDemoComponent', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [TestingDemoComponent],
    });
  });

  it('toggles navigator.onLine mock and manages in-memory storage entries', () => {
    const fixture = TestBed.createComponent(TestingDemoComponent);
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;

    const summary = host.querySelector('[data-testid="testing-mock-summary"]') as HTMLElement;
    expect(summary.textContent).toContain('online=true');

    const toggleBtn = host.querySelector(
      '[data-testid="testing-toggle-online"]',
    ) as HTMLButtonElement;
    toggleBtn.click();
    fixture.detectChanges();
    expect(summary.textContent).toContain('online=false');

    const addBtn = host.querySelector('[data-testid="testing-add-storage"]') as HTMLButtonElement;
    addBtn.click();
    fixture.detectChanges();
    expect(host.textContent).toContain('locale');
    expect(host.textContent).toContain('en-US');
  });

  it('records signal stream emissions and updates assertion statuses', () => {
    const fixture = TestBed.createComponent(TestingDemoComponent);
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;

    const incBtn = host.querySelector(
      '[data-testid="testing-emit-increment"]',
    ) as HTMLButtonElement;
    incBtn.click();
    fixture.detectChanges();

    const batchBtn = host.querySelector('[data-testid="testing-emit-batch"]') as HTMLButtonElement;
    batchBtn.click();
    fixture.detectChanges();

    const emissions = host.querySelector('[data-testid="testing-emissions-list"]') as HTMLElement;
    expect(emissions.textContent).toContain('15');

    const assertions = host.querySelector('[data-testid="testing-assertions-list"]') as HTMLElement;
    expect(assertions.textContent).toContain('PASS');
    expect(assertions.textContent).not.toContain('FAIL');
  });
});
