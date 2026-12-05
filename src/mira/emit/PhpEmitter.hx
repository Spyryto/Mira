package mira.emit;

import mira.MiraError;
import mira.Target;
import mira.syntax.Definition;
import mira.resolve.Mangle;
import mira.resolve.Symbols;
import mira.emit.SourceLocations.GeneratedLocation;

class PhpEmitter {
    public static function emit(definitions:Array<Definition>, symbols:Symbols, ?locations:Array<GeneratedLocation>, ?guards:haxe.ds.ObjectMap<Dynamic,mira.types.NumericGuard>, ?comparisons:haxe.ds.ObjectMap<Dynamic,mira.types.ScalarComparison>, ?scalarMatches:haxe.ds.ObjectMap<Dynamic,Array<mira.types.NativeVariants.NativeCase>>, ?provenPresence:haxe.ds.ObjectMap<Dynamic,Bool>,?nativeCalls:haxe.ds.ObjectMap<Dynamic,String>):String {
        final lines = ["<?php", "declare(strict_types=1);", ""];
        var generatedLine = lines.length + 1;
        for (definition in definitions) {
            final first = lines.length;
            if (definition.isExtern()) {
                final nativeBody = definition.externPhp;
                if (nativeBody == null) throw new MiraError("Extern has no PHP implementation",definition.origin);
                final args = [for (param in definition.parameters) "$" + Mangle.name(param)];
                lines.push("function " + Mangle.selector(definition.labels) + "(" + args.join(", ") + ") {");
                if (nativeBody.expression) lines.push("  return (" + nativeBody.code + ");");
                else for (line in nativeBody.code.split("\n")) lines.push(line);
                lines.push("}");
                lines.push("");
                if (locations != null) generatedLine = SourceLocations.append(locations,definition,lines,first,generatedLine);
                continue;
            }
            if (definition.body == null) throw new MiraError("Missing resolved body", definition.origin);
            // Function parameters shadow outer named values, but global values remain
            // accessible from every function in both backends.
            final visibleGlobals = symbols.globalsOf(definition.modulePath).concat(definition.importedGlobals);
            final scope = definition.isFunction()
                ? definition.parameters.concat(visibleGlobals) : visibleGlobals;
            final expr = SourceEmitter.expression(
                cast (definition.scalarValue == null ? definition.body : definition.scalarValue), Php, scope, symbols.hostNames, guards, comparisons, scalarMatches, provenPresence,nativeCalls
            );

            if (definition.isStatement) {
                lines.push(expr + ";");
            } else if (definition.isFunction()) {
                final args = [for (param in definition.parameters) "$" + Mangle.name(param)];
                lines.push("function " + Mangle.selector(definition.labels)
                    + "(" + args.join(", ") + ") {");
                // PHP named functions do not capture top-level variables
                // automatically. Exclude parameters to preserve lexical shadows.
                final globals = [for (name in visibleGlobals)
                    if (definition.parameters.indexOf(name) == -1) "$" + Mangle.name(name)];
                if (globals.length > 0) lines.push("  global " + globals.join(", ") + ";");
                final tail = SourceEmitter.tailStatements(
                    cast (definition.scalarValue == null ? definition.body : definition.scalarValue), Php,
                    scope,definition.parameters,symbols.hostNames,guards,comparisons,scalarMatches,provenPresence,nativeCalls);
                lines.push("  " + (tail == null ? "return " + expr + ";" : tail));
                lines.push("}");
                lines.push("");
            } else {
                lines.push("$" + Mangle.name(definition.name) + " = " + expr + ";");
            }
            if (locations != null) generatedLine = SourceLocations.append(
                locations, definition, lines, first, generatedLine);
        }
        return lines.join("\n") + "\n";
    }
}
