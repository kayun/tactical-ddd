export interface CompositionRootGeneratorSchema {
  project: string;
  preset?: 'none' | 'react' | 'react-native' | 'vue' | 'lit';
}
