import { MockComponent } from './mock-component';

describe('MockComponent', () => {
  it('should create a dummy class with specified outputs', () => {
    const MockClass = MockComponent<any>({
      selector: 'app-dummy',
      outputs: ['change'],
    });

    const instance = new MockClass();
    expect(instance.change).toBeDefined();
    expect(typeof instance.change.emit).toBe('function');
  });

  it('should desugar models into inputs and outputs', () => {
    const MockClass = MockComponent<any>({
      selector: 'app-dummy',
      models: ['value'],
    });

    const instance = new MockClass();
    expect(instance.valueChange).toBeDefined();
    expect(typeof instance.valueChange.emit).toBe('function');
  });

  it('should preserve custom providers without requiring @angular/forms', () => {
    const MockClass = MockComponent<any>({
      selector: 'app-custom-provider',
      inputs: ['label'],
      providers: [{ provide: 'TEST_TOKEN', useValue: 42 }],
    });

    const cmpMeta = (MockClass as any).ɵcmp;
    expect(cmpMeta.providersResolver).toBeDefined();
  });
});
