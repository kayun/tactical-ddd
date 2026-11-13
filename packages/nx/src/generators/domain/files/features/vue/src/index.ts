export * from './lib/<%= name %>-features.module<% if (esm) { %>.js<% } %>';
export * from './lib/composables/use-<%= name %>-facade<% if (esm) { %>.js<% } %>';
