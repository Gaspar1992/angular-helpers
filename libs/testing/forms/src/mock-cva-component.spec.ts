import { Component, provideZonelessChangeDetection } from '@angular/core';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { MockControlValueAccessorComponent } from './mock-cva-component';

describe('MockControlValueAccessorComponent', () => {
  it('should provide NG_VALUE_ACCESSOR and implement ControlValueAccessor methods', () => {
    const MockCvaClass = MockControlValueAccessorComponent<any>({
      selector: 'app-cva',
      inputs: ['placeholder'],
      outputs: ['blurred'],
      models: ['value'],
    });

    const cmpMeta = (MockCvaClass as any).ɵcmp;
    expect(cmpMeta.providersResolver).toBeDefined();

    const instance = new MockCvaClass();
    expect(typeof instance.writeValue).toBe('function');
    expect(typeof instance.registerOnChange).toBe('function');
    expect(typeof instance.registerOnTouched).toBe('function');
    expect(typeof instance.setDisabledState).toBe('function');
    expect(typeof instance.blurred.emit).toBe('function');
    expect(typeof instance.valueChange.emit).toBe('function');

    instance.writeValue('hello');
    instance.registerOnChange(() => {});
    instance.registerOnTouched(() => {});
    instance.setDisabledState(true);
  });

  it('should bind cleanly to ReactiveFormsModule FormControl', () => {
    const MockInput = MockControlValueAccessorComponent({
      selector: 'app-mock-input',
    });

    @Component({
      selector: 'app-form-host',
      imports: [ReactiveFormsModule, MockInput],
      template: `<app-mock-input [formControl]="control" />`,
    })
    class HostComponent {
      readonly control = new FormControl('initial');
    }

    TestBed.configureTestingModule({
      providers: [provideZonelessChangeDetection()],
      imports: [HostComponent],
    });

    const fixture = TestBed.createComponent(HostComponent);
    fixture.detectChanges();

    expect(fixture.componentInstance.control.value).toBe('initial');
    fixture.componentInstance.control.setValue('updated');
    fixture.detectChanges();
    expect(fixture.componentInstance.control.value).toBe('updated');
  });
});
