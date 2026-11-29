package mira.syntax;

import mira.types.Type;

// Parser-only declaration; never an identity or semantic Type variant.
typedef AliasTemplate = {
    final arity:Int;
    final body:Type;
}
