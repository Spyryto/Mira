package mira;

import mira.lex.Lexer;
import mira.lex.Token;
import mira.resolve.Symbols;
import mira.syntax.Definition;
import mira.syntax.ExpressionParser;
import mira.syntax.ExpressionOrigins;
import mira.emit.JsEmitter;
import mira.emit.PhpEmitter;
import mira.emit.SourceLocations.GeneratedLocation;

class Compiler {
    public static function parse(source:String, ?host:HostEnvironment,
        ?readModule:String->Null<String>, ?entry:String, ?origins:ExpressionOrigins, ?visibility:mira.types.TypeVisibility, ?providers:mira.resolve.ProviderBindings, allowContracts:Bool = false, allowUnbound:Bool = false, ?interfaceData:mira.types.InterfaceReport, ?profile:mira.CompileProfile, ?metaBody:(Definition,Symbols,Map<String,mira.types.Type>,ExpressionOrigins)->Null<mira.syntax.Expr>, ?metaDeclarations:(String,Map<String,mira.types.Type>,Map<String,mira.syntax.AliasTemplate>,mira.types.TypeVisibility,Array<Definition>,Token)->Array<Definition>):Array<Definition> {
        final types = new Map<String,mira.types.Type>();
        final aliases = new Map<String,mira.syntax.AliasTemplate>();
        final moduleTypes = new Map<String,Map<String,mira.types.Type>>();
        final moduleAliases = new Map<String,Map<String,mira.syntax.AliasTemplate>>();
        final bindings = new Map<String,Array<mira.resolve.ImportBinding>>();
        // Trust the typed GUI ABI only for the exact library implementation.
        // The same AST is emitted; checking never rewrites a descriptor.
        final guiLines = origins != null ? mira.types.GuiTypes.prefixLines(source) : 0;
        var importedGui = false;
        var importedTypedStyles = false;
        var importedGrammar = false;
        var trackedRead = readModule;
        if (origins != null && readModule != null) trackedRead = function(path:String):Null<String> {
            final text = readModule(path);
            if (path == "lib/gui.mira") importedGui = text != null && mira.types.GuiTypes.matches(text);
            if (path == "lib/grammar.mira") importedGrammar = text != null && text == haxe.Resource.getString("lib/grammar.mira");
            if (path == "lib/gui-typed-styles.mira") importedTypedStyles = text != null && text == haxe.Resource.getString("lib/gui-typed-styles.mira");
            return text;
        };
        final definitions = Modules.collect(source, trackedRead, entry,types,moduleTypes,interfaceData == null ? null : interfaceData.publicTypes,bindings,visibility,interfaceData == null ? null : interfaceData.reexports,interfaceData == null ? null : interfaceData.edges,providers,allowContracts,allowUnbound,null,aliases,moduleAliases,interfaceData == null ? null : interfaceData.publicTypeAliases,metaDeclarations);
        if (interfaceData != null) interfaceData.moduleTypes = moduleTypes;
        if (profile != null) profile.mark("collect");
        final groups = new Map<String,Array<Definition>>();
        for (definition in definitions) {
            final key = definition.modulePath == null ? "" : definition.modulePath;
            if (!groups.exists(key)) groups.set(key,[]);
            groups.get(key).push(definition);
        }
        final scopes = new Map<String,Symbols>();
        for (key => group in groups)
            scopes.set(key,new Symbols(group,host == null ? null : host.forModule(key == "" ? null : key),key == "" ? null : key,bindings.get(key)));
        if (profile != null) profile.mark("scopes");
        for (definition in definitions) {
            if (definition.isExtern() && (host == null || !host.allowExterns))
                throw new MiraError("Native extern requires explicit host permission",definition.origin);
            if (definition.body != null || definition.isAbstractContract) continue; // synthesized sum constructor
            final key = definition.modulePath == null ? "" : definition.modulePath;
            final locals = definition.isFunction() ? definition.parameters : [];
            final localTypes = key == "" ? types : moduleTypes.get(key);
            // Trusted opt-in bootstrap hook, after collection of signatures
            // and scope, before checking. Ordinary source has no such authority.
            if (metaBody != null) {
                final generated = metaBody(definition,scopes.get(key),localTypes,origins);
                if (generated != null) {
                    definition.body = generated;
                    continue;
                }
            }
            var bindingScope:Map<String,mira.syntax.ExpressionOrigins.LexicalBinding> = null;
            if (origins != null && origins.trackBindings) {
                bindingScope = new Map<String,mira.syntax.ExpressionOrigins.LexicalBinding>();
                for (i in 0...definition.parameters.length) {
                    if (i >= definition.parameterOrigins.length) continue;
                    final anchor = definition.parameterOrigins[i];
                    final binding:mira.syntax.ExpressionOrigins.LexicalBinding = {name:definition.parameters[i],kind:"parameter",anchor:anchor};
                    bindingScope.set(binding.name,binding);
                    origins.recordBinding(binding,i < definition.parameterTokens.length ? definition.parameterTokens[i] : [anchor],true);
                    origins.recordSite(definition.origin,binding,"FunctionParameter",i);
                }
            }
            definition.body = new ExpressionParser(definition.bodyTokens, scopes.get(key), locals, false, null, origins,localTypes,key == "" ? aliases : moduleAliases.get(key),bindingScope).parse();
        }
        final result = [for (definition in definitions) definition.canonical()];
        if (guiLines > 0 || importedGui || importedTypedStyles) for (definition in result) {
            final token = definition.origin;
            definition.guiPrimitive = definition.isFunction() && definition.modulePath == null &&
                ((importedGui && token.file == "lib/gui.mira") ||
                 (guiLines > 0 && token.file == null && token.line <= guiLines) ||
                 (importedTypedStyles && importedGrammar && token.file == "lib/gui-typed-styles.mira" && definition.selector() == "styled:with styles:"));
        }
        if (profile != null) profile.mark("expressions");
        return result;
    }

    public static function transpile(source:String, target:Target, ?host:HostEnvironment,
        ?locations:Array<GeneratedLocation>, ?readModule:String->Null<String>, ?entry:String):String {
        final definitions = parse(source, host, readModule, entry);
        for (definition in definitions) {
            if (definition.isExtern()) throw new MiraError("Native extern requires checked compilation",definition.origin);
            if (definition.scalarValue != null) throw new MiraError("Scalar variants require checked compilation",definition.origin);
        }
        final symbols = new Symbols(definitions, host);
        return switch (target) {
            case JavaScript: JsEmitter.emit(definitions, symbols, locations);
            case Php: PhpEmitter.emit(definitions, symbols, locations);
        };
    }

    // The same parsed AST reaches checking and emission. Proven numeric
    // guards and scalar representation facts can specialize native output.
    public static function transpileChecked(source:String,target:Target,?host:HostEnvironment,
        ?locations:Array<GeneratedLocation>,?readModule:String->Null<String>,?entry:String, ?treeShake:Bool = false, ?optimization:Dynamic, ?providers:mira.resolve.ProviderBindings, ?profile:mira.CompileProfile,
        ?beforeCheck:(Array<Definition>,ExpressionOrigins)->Void, ?metaBody:(Definition,Symbols,Map<String,mira.types.Type>,ExpressionOrigins)->Null<mira.syntax.Expr>, ?metaDeclarations:(String,Map<String,mira.types.Type>,Map<String,mira.syntax.AliasTemplate>,mira.types.TypeVisibility,Array<Definition>,Token)->Array<Definition>):String {
        if (profile != null) profile.begin();
        final origins = new ExpressionOrigins();
        final visibility = new mira.types.TypeVisibility();
        final definitions = parse(source,host,readModule,entry,origins,visibility,providers,true,false,null,profile,metaBody,metaDeclarations);
        // Trusted compiler extensions only, after resolution and before checking.
        if (beforeCheck != null) beforeCheck(definitions,origins);
        return transpileCheckedDefinitions(definitions,target,origins,visibility,host,locations,treeShake,optimization,profile);
    }

    // Internal trusted, resolved-AST entry. Callers must uphold the frontend
    // invariants. Never expose this unrestricted entry as a native extern.
    public static function transpileCheckedDefinitions(definitions:Array<Definition>,target:Target,
        origins:ExpressionOrigins,visibility:mira.types.TypeVisibility,?host:HostEnvironment,
        ?locations:Array<GeneratedLocation>,treeShake:Bool = false,?optimization:Dynamic,?profile:mira.CompileProfile,?verifyTypes:Array<Dynamic>->Void):String {
        final guards = new haxe.ds.ObjectMap<Dynamic,mira.types.NumericGuard>();
        final comparisons = target == Php ? new haxe.ds.ObjectMap<Dynamic,mira.types.ScalarComparison>() : null;
        final scalarMatches = new haxe.ds.ObjectMap<Dynamic,Array<mira.types.NativeVariants.NativeCase>>();
        final provenPresence = new haxe.ds.ObjectMap<Dynamic,Bool>();
        final checked = new mira.types.TypeChecker(origins,host == null ? HostEnvironment.empty() : host,guards,visibility,comparisons,scalarMatches,provenPresence).check(definitions);
        if (verifyTypes != null) verifyTypes(checked);
        if (profile != null) profile.mark("checking");
        // Per-compilation emission evidence; no new source-level builtin.
        final nativeCalls = target == Php && treeShake ? new haxe.ds.ObjectMap<Dynamic,String>() : null;
        if (treeShake) {
            mira.optimize.Forwarders.run(definitions,guards,comparisons,scalarMatches,provenPresence,nativeCalls);
            definitions = mira.optimize.TreeShaker.run(definitions,guards,optimization,nativeCalls);
            if (profile != null) profile.mark("pruning");
        }
        final symbols = new Symbols(definitions,host);
        final result = switch (target) {
            case JavaScript: JsEmitter.emit(definitions,symbols,locations,guards,scalarMatches,provenPresence);
            case Php: PhpEmitter.emit(definitions,symbols,locations,guards,comparisons,scalarMatches,provenPresence,nativeCalls);
        };
        if (profile != null) profile.mark("emission");
        return result;
    }

    // Checking is opt-in while the type system is experimental.
    public static function check(source:String, ?host:HostEnvironment,
        ?readModule:String->Null<String>, ?entry:String, ?providers:mira.resolve.ProviderBindings):Array<Dynamic> {
        final origins = new ExpressionOrigins();
        final visibility = new mira.types.TypeVisibility();
        return new mira.types.TypeChecker(origins,host == null ? HostEnvironment.empty() : host,null,visibility).check(parse(source,host,readModule,entry,origins,visibility,providers,true,true));
    }

    public static function scopeAt(source:String,line:Int,column:Int,?host:HostEnvironment,?readModule:String->Null<String>):Dynamic {
        final origins = new ExpressionOrigins();
        final visibility = new mira.types.TypeVisibility();
        return new mira.types.TypeChecker(origins,host == null ? HostEnvironment.empty() : host,null,visibility)
            .scopeAt(parse(source,host,readModule,null,origins,visibility,null,true,true),line,column);
    }

    public static function interfaces(source:String,?host:HostEnvironment,?readModule:String->Null<String>,?entry:String,?providers:mira.resolve.ProviderBindings):Dynamic {
        final origins = new ExpressionOrigins();
        final visibility = new mira.types.TypeVisibility();
        final data = new mira.types.InterfaceReport();
        // Observe actual resolver reads, including inherited contracts and
        // legacy files. No second read, file access or new cache.
        final reads:Array<{path:String,fingerprint:String}> = [];
        var trackedRead:String->Null<String> = null;
        if (readModule != null) trackedRead = function(path:String):Null<String> {
            final text = readModule(path);
            if (text != null) reads.push({path:path,fingerprint:haxe.crypto.Sha256.encode(text)});
            return text;
        };
        final program = parse(source,host,trackedRead,entry,origins,visibility,providers,true,true,data);
        final checker = new mira.types.TypeChecker(origins,host == null ? HostEnvironment.empty() : host,null,visibility);
        final rows = checker.check(program);
        final report:Dynamic = data.build(rows,checker,providers);
        report.sourceInputs = {entry:haxe.crypto.Sha256.encode(source),reads:reads};
        return report;
    }

    public static function specialize(source:String,name:String,args:Array<mira.types.Type>,?host:HostEnvironment,
        ?readModule:String->Null<String>,?entry:String):Dynamic {
        final origins = new ExpressionOrigins();
        final visibility = new mira.types.TypeVisibility();
        return new mira.types.TypeChecker(origins,host == null ? HostEnvironment.empty() : host,null,visibility)
            .specialize(parse(source,host,readModule,entry,origins,visibility,null,true,true),name,args);
    }

    // No checking, optimization or execution: retain actual source occurrences.
    public static function usages(source:String,?host:HostEnvironment,?readModule:String->Null<String>,?entry:String,?providers:mira.resolve.ProviderBindings):Dynamic {
        final origins = new ExpressionOrigins();
        return mira.syntax.UsageReport.build(parse(source,host,readModule,entry,origins,new mira.types.TypeVisibility(),providers,true,true),origins);
    }

    public static function inspectTokens(source:String):String {
        final tokens = new Lexer(source).tokenize();
        final items:Array<Dynamic> = [];
        for (token in tokens) {
            items.push({
                kind: Std.string(token.kind),
                value: token.value,
                line: token.line,
                column: token.column
            });
        }
        return haxe.Json.stringify(items, null, "  ");
    }
}
