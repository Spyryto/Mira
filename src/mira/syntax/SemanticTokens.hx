package mira.syntax;

import mira.Compiler;
import mira.HostEnvironment;
import mira.MiraError;
import mira.lex.Lexer;
import mira.lex.Token.SourceSpan;
import mira.resolve.ProviderBindings;

// Presentation-neutral source ranges. All selector label tokens come from
// the winning resolver match, including optional colons.
class SemanticTokens {
    public static function inspect(source:String, ?host:HostEnvironment,
        ?readModule:String->Null<String>, ?providers:ProviderBindings):Dynamic {
        final comments:Array<SourceSpan> = [];
        final lexical = new Lexer(source).tokenize(comments);
        final ranges:Array<Dynamic> = [];
        final anchors = new Map<String,Dynamic>();
        for (token in lexical) {
            final kind = switch (token.kind) {
                case End: null;
                case Number: "number";
                case Text: "string";
                case Word: token.value == "true" || token.value == "false" ? "boolean"
                    : token.value == "_" ? "placeholder" : "word";
                case Symbol: "()[]{}:,;".indexOf(token.value) >= 0 ? "punctuation" : "operator";
            };
            if (kind == null) continue;
            final row:Dynamic = {kind:kind,line:token.line,column:token.column,
                endLine:token.endLine,endColumn:token.endColumn};
            ranges.push(row);
            anchors.set(token.line + ":" + token.column,row);
        }
        for (comment in comments) ranges.push({kind:"comment",line:comment.line,column:comment.column,
            endLine:comment.endLine,endColumn:comment.endColumn});
        var resolution = "resolved-selectors";
        var diagnostic:Dynamic = null;
        var typing = "unavailable";
        var typeDiagnostic:Dynamic = null;
        var types:Dynamic = null;
        try {
            final origins = new ExpressionOrigins(true);
            final visibility = new mira.types.TypeVisibility();
            final program = Compiler.parse(source,host,readModule,null,origins,visibility,providers,true,true);
            // Match canonical resolved names against actual source declarations.
            // Do not guess targets for synthesized constructors or host names.
            final globals = new Map<String,ExpressionOrigins.LexicalBinding>();
            for (definition in program) {
                if (definition.isStatement || definition.isFunction() || definition.nameTokens.length == 0) continue;
                final binding:ExpressionOrigins.LexicalBinding = {name:definition.name,kind:"global",anchor:definition.nameTokens[0]};
                globals.set(definition.name,binding);
                origins.recordBinding(binding,definition.nameTokens,true);
            }
            for (reference in origins.globalReferences) {
                final binding = globals.get(reference.name);
                if (binding != null) origins.recordBinding(binding,reference.tokens,false);
            }
            // The parser records exact occurrences while resolving its lexical scope.
            for (occurrence in origins.bindingOccurrences) {
                final binding = occurrence.binding;
                final declaration = {file:binding.anchor.file,line:binding.anchor.line,column:binding.anchor.column,
                    endLine:binding.anchor.endLine,endColumn:binding.anchor.endColumn};
                for (token in occurrence.tokens) {
                    if (token.file != null) continue;
                    final anchor = anchors.get(token.line + ":" + token.column);
                    if (anchor == null || anchor.endLine != token.endLine || anchor.endColumn != token.endColumn
                        || (anchor.kind != "word" && anchor.kind != "placeholder")) continue;
                    anchor.kind = "binding-" + binding.kind;
                    anchor.symbol = binding.name;
                    anchor.declaration = declaration;
                    anchor.usage = occurrence.declaration ? "declaration" : "reference";
                    anchor.bindingId = haxe.Json.stringify([binding.anchor.file,binding.anchor.line,binding.anchor.column]);
                }
            }
            for (definition in program) {
                if (!definition.isFunction() || definition.labelTokens.length == 0) continue;
                final first = definition.labelTokens[0];
                final declaration = {file:first.file,line:first.line,column:first.column};
                for (token in definition.labelTokens) {
                    if (token.file != null) continue;
                    final anchor = anchors.get(token.line + ":" + token.column);
                    if (anchor == null || anchor.endLine != token.endLine || anchor.endColumn != token.endColumn
                        || (anchor.kind != "word" && anchor.kind != "punctuation")) continue;
                    anchor.kind = "selector-declaration";
                    anchor.symbol = definition.selector();
                    anchor.declaration = declaration;
                    anchor.usage = "declaration";
                }
            }
            final report = UsageReport.build(program,origins,true);
            final occurrences:Array<Dynamic> = report.occurrences;
            for (occurrence in occurrences) {
                if (occurrence.file != null) continue;
                if (occurrence.category == "unclassified") continue;
                final labels:Array<Dynamic> = occurrence.labels;
                final spans = labels.length == 0 ? [occurrence] : labels;
                for (span in spans) {
                    if (span.file != null) continue;
                    final anchor = anchors.get(span.line + ":" + span.column);
                    if (anchor == null || anchor.endLine != span.endLine || anchor.endColumn != span.endColumn
                        || (anchor.kind != "word" && anchor.kind != "punctuation")) continue;
                    anchor.kind = "selector-" + occurrence.category;
                    anchor.symbol = occurrence.symbol;
                    anchor.declaration = occurrence.declaration;
                    anchor.usage = occurrence.kind;
                }
            }
            // Checking is independent from resolution: invalid types must
            // not erase successfully resolved names or lexical highlighting.
            try {
                final checker = new mira.types.TypeChecker(origins,host == null ? HostEnvironment.empty() : host,null,visibility);
                types = checker.inspectSourceTypes(program);
                typing = "checked";
                final declarations:Array<Dynamic> = types.declarations;
                final byName = new Map<String,String>();
                for (d in declarations) byName.set(d.name,d.type);
                for (range in ranges) if ((range.kind == "binding-global" || range.kind == "selector-declaration") && range.usage == "declaration" && byName.exists(range.symbol)) {
                    range.inferredType = byName.get(range.symbol);
                    range.typeRole = "declaration";
                }
                // A source anchor can belong to more than one lowered node.
                // Keep all expression spans in the report, but never choose
                // an ambiguous tooltip arbitrarily.
                final candidates = new Map<String,Dynamic>();
                final ambiguous = new Map<String,Bool>();
                final expressions:Array<Dynamic> = types.expressions;
                for (item in expressions) {
                    final key = item.anchor.line + ":" + item.anchor.column;
                    final previous = candidates.get(key);
                    if (previous != null && (previous.type != item.type || previous.kind != item.kind))
                        ambiguous.set(key,true);
                    else candidates.set(key,item);
                }
                for (key => item in candidates) {
                    if (ambiguous.exists(key)) continue;
                    final range = anchors.get(key);
                    if (range == null || range.endLine != item.anchor.endLine || range.endColumn != item.anchor.endColumn
                        || range.kind == "comment" || range.usage == "declaration") continue;
                    range.inferredType = item.type;
                    range.typeRole = item.kind;
                }
            } catch (error:MiraError) {
                typing = "error";
                typeDiagnostic = error.diagnostic;
            }
        } catch (error:MiraError) {
            resolution = "lexical";
            diagnostic = error.diagnostic;
        }
        ranges.sort(function(a,b) {
            final order = Reflect.compare(a.line,b.line);
            return order == 0 ? Reflect.compare(a.column,b.column) : order;
        });
        return {schemaVersion:1,resolution:resolution,diagnostic:diagnostic,typing:typing,typeDiagnostic:typeDiagnostic,types:types,ranges:ranges};
    }
}
