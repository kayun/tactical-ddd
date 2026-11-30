import { mount } from '@vue/test-utils';
import { Container, type ServiceIdentifier } from 'inversify';
import { createApp, defineComponent, h } from 'vue';

import {
  DI_CONTAINER,
  diPlugin,
  type DIPluginOptions,
  useInjection,
} from './di-plugin.js';

interface Greeter {
  greet(): string;
}

const Greeter = {
  $: Symbol.for('Greeter') as ServiceIdentifier<Greeter>,
};

const Greeting = defineComponent({
  setup() {
    const greeter = useInjection(Greeter.$);

    return () => h('p', greeter.greet());
  },
});

describe('diPlugin / useInjection', () => {
  const makeContainer = () => {
    const container = new Container();

    container.bind(Greeter.$).toConstantValue({ greet: () => 'hello' });

    return container;
  };

  it('resolves a token in a mounted component, typed by the token', () => {
    const wrapper = mount(Greeting, {
      global: { plugins: [[diPlugin, { container: makeContainer() }]] },
    });

    expect(wrapper.text()).toBe('hello');
  });

  it('throws a contextual error when the plugin is not installed', () => {
    expect(() =>
      mount(Greeting, {
        global: {
          config: { warnHandler: () => undefined },
        },
      }),
    ).toThrow('useInjection needs diPlugin');
  });

  it('throws a contextual error when installed without the container', () => {
    expect(() => createApp(Greeting).use(diPlugin)).toThrow(
      'diPlugin needs the application container',
    );
    expect(() =>
      createApp(Greeting).use(diPlugin, {} as DIPluginOptions),
    ).toThrow('diPlugin needs the application container');
  });

  it('exposes the key so an application can provide the container itself', () => {
    const container = makeContainer();
    const wrapper = mount(Greeting, {
      global: { provide: { [DI_CONTAINER as symbol]: container } },
    });

    expect(wrapper.text()).toBe('hello');
  });
});
