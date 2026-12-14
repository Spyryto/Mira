package mira.studio;

import mira.Compiler;
import mira.HostEnvironment;
import mira.Target;
import mira.MiraError;
import mira.syntax.Expr;
import mira.syntax.Definition;
import mira.types.Type;
import mira.resolve.Symbols;
import mira.emit.SourceLocations.GeneratedLocation;

class Bridge {
    public static function main():Void {
        final global:Dynamic = js.Syntax.code("globalThis");
        Reflect.setField(global, "MiraStudioCompiler", {
            compile: compile,
            check: check,
            scopeAt: scopeAt,
            specialize: specialize,
            tokens: tokens,
            lexRecords: lexRecords,
            semanticTokens: semanticTokens,
            ast: ast,
            parseBodies: parseBodies,
            roundTripExpression: roundTripExpression,
            #if !mira_historical_baseline
            compileClosedExpression: compileClosedExpression,
            compileWithClosedPass: compileWithClosedPass,
            compileWithMetaBodies: compileWithMetaBodies,
            compileWithMetaDeclarations: compileWithMetaDeclarations,
            compileWithExistingMeta: compileWithExistingMeta,
            #end
            usages: usages,
            trace: trace,
            exploreModules: exploreModules,
            interfaces: interfaces,
            verifyContract: verifyContract,
            constantData: constantData,
            styleContractSource: styleContractSource,
            typedStylesSource: typedStylesSource,
            grammarSource: grammarSource,
            grammarAnalyze: grammarAnalyze,
            grammarEmit: grammarEmit,
            version: "0.108"
        });
    }

    // Studio bundles the actual library as a Haxe resource. Optional virtual
    // project files are supplied explicitly, never fetched by source code.
    static function resolver(?modulesJson:String):String->Null<String> {
        final files = new Map<String, String>();
        final gui = haxe.Resource.getString("lib/gui.mira");
        if (gui != null) files.set("lib/gui.mira", gui);
        final typedStyles = typedStylesSource();
        if (typedStyles != null) files.set("lib/gui-typed-styles.mira",typedStyles);
        files.set("lib/grammar.mira",grammarSource());
        final functionalTypes = haxe.Resource.getString("lib/common/Functional/Types.mira");
        if (functionalTypes != null) files.set("Functional / Types",functionalTypes);
        if (modulesJson != null) {
            final supplied:Dynamic = haxe.Json.parse(modulesJson);
            if (supplied == null || !Reflect.isObject(supplied) || Std.isOfType(supplied, Array)
                || Std.isOfType(supplied, String)) throw new MiraError("Expected a module file map");
            for (name in Reflect.fields(supplied)) {
                final value:Dynamic = Reflect.field(supplied, name);
                if (!Std.isOfType(value, String)) throw new MiraError("Module source must be text: " + name);
                files.set(name, value);
            }
        }
        return function(name) {
            if (files.exists(name)) return files.get(name);
            return files.get(name.split(" / ").join("/") + ".mira");
        };
    }

    public static function compile(source:String, targetName:String, ?hostJson:String,
        ?withLocations:Bool = false, ?modulesJson:String, ?checked:Bool = false, ?treeShake:Bool = false, ?bindingsJson:String, ?withProfile:Bool = false):Dynamic {
        final profile = withProfile ? new mira.CompileProfile() : null;
        final locations:Array<GeneratedLocation> = withLocations ? [] : null;
        final optimization:Dynamic = {};
        final result = safely(function() {
            final target = switch (targetName) {
                case "js": JavaScript;
                case "php": Php;
                default: throw new MiraError("Unknown target: " + targetName);
            };
            final host = hostJson == null ? HostEnvironment.empty()
                : HostEnvironment.fromJson(hostJson);
            if (treeShake && !checked) throw new MiraError("Tree shaking requires checked compilation");
            if (withProfile && !checked) throw new MiraError("Profiling requires checked compilation");
            if (bindingsJson != null && !checked) throw new MiraError("Provider bindings require checked compilation");
            final providers = bindingsJson == null ? null : mira.resolve.ProviderBindings.fromJson(bindingsJson);
            return checked ? Compiler.transpileChecked(source,target,host,locations,resolver(modulesJson),null,treeShake,optimization,providers,profile)
                : Compiler.transpile(source, target, host, locations, resolver(modulesJson));
        });
        if (withLocations && result.ok) {
            Reflect.setField(result, "locations", locations);
            // The IDE uses the compiler's real mangling for the entry result.
            // Imported definitions have a file origin and are not candidates.
            for (location in locations) if (location.file == null
                && (location.name == "result" || StringTools.endsWith(location.name, " / result"))) {
                Reflect.setField(result,"resultBinding",mira.resolve.Mangle.name(location.name));
                break;
            }
        }
        if (treeShake && result.ok) Reflect.setField(result,"optimization",optimization);
        if (withProfile && result.ok) Reflect.setField(result,"profile",profile.report());
        return result;
    }

    public static function check(source:String, ?hostJson:String, ?modulesJson:String, ?bindingsJson:String):Dynamic {
        return safely(function() {
            final host = hostJson == null ? HostEnvironment.empty() : HostEnvironment.fromJson(hostJson);
            final providers = bindingsJson == null ? null : mira.resolve.ProviderBindings.fromJson(bindingsJson);
            return haxe.Json.stringify(Compiler.check(source,host,resolver(modulesJson),null,providers), null, "  ");
        });
    }

    public static function scopeAt(source:String,line:Int,column:Int,?hostJson:String,?modulesJson:String):Dynamic {
        return safely(function() {
            final host = hostJson == null ? HostEnvironment.empty() : HostEnvironment.fromJson(hostJson);
            return haxe.Json.stringify(Compiler.scopeAt(source,line,column,host,resolver(modulesJson)));
        });
    }

    public static function specialize(source:String,name:String,argsJson:String,?hostJson:String,?modulesJson:String):Dynamic {
        return safely(function() {
            final host = hostJson == null ? HostEnvironment.empty() : HostEnvironment.fromJson(hostJson);
            final input:Dynamic = haxe.Json.parse(argsJson);
            if (!Std.isOfType(input,Array)) throw new MiraError("Expected specialization argument types");
            final args:Array<Dynamic> = cast input;
            final types = [for (i in 0...args.length) mira.types.HostTypeCodec.decode(args[i],"argument "+i)];
            return haxe.Json.stringify(Compiler.specialize(source,name,types,host,resolver(modulesJson)),null,"  ");
        });
    }

    public static function constantData(source:String,name:String):Dynamic {
        return safely(function() return mira.types.ConstantData.json(mira.types.ConstantData.read(source,name)));
    }

    public static function grammarSource():String return haxe.Resource.getString("lib/grammar.mira");

    public static function grammarAnalyze(source:String,name:String,input:String):Dynamic {
        return safely(function() {
            final value = mira.types.ConstantData.read(grammarSource() + "\n" + source,name,true,"Grammar");
            final machine = new mira.grammar.GrammarCompiler().compile(value);
            final result = machine.trace(input);
            Reflect.setField(result,"grammar",haxe.Json.parse(mira.types.ConstantData.json(value)));
            return haxe.Json.stringify(result,null,"  ");
        });
    }

    public static function grammarEmit(source:String,name:String,target:String):Dynamic {
        return safely(function() return mira.grammar.GrammarCompiler.fromSource(grammarSource(),source,name).emit(target));
    }

    public static function typedStylesSource():Null<String> return haxe.Resource.getString("lib/gui-typed-styles.mira");

    public static function styleContractSource():Null<String> {
        return haxe.Resource.getString("lib/gui-style-contract.mira");
    }

    // Temporary bootstrap ABI: project the real Haxe tokens into the structural
    // record contract declared in lib/compiler/Compiler/Lexical Data.mira.
    // No JSON round trip and no second lexer. Unexpected failures propagate.
    public static function lexRecords(source:String):Dynamic {
        try {
            final tokens = new mira.lex.Lexer(source).tokenize();
            return {tokens: [for (token in tokens) {
                kind: Std.string(token.kind), value: token.value,
                line: token.line, column: token.column,
                endLine: token.endLine, endColumn: token.endColumn
            }], errors: []};
        } catch (error:MiraError) {
            final d = error.diagnostic;
            return {tokens: [], errors: [{
                code: d.code, message: d.message, line: d.line,
                column: d.column, endLine: d.endLine, endColumn: d.endColumn
            }]};
        }
    }

    public static function tokens(source:String):Dynamic {
        return safely(function() return Compiler.inspectTokens(source));
    }

    public static function semanticTokens(source:String,?hostJson:String,?modulesJson:String,?bindingsJson:String):Dynamic {
        return safely(function() {
            final host = hostJson == null ? HostEnvironment.empty() : HostEnvironment.fromJson(hostJson);
            final providers = bindingsJson == null ? null : mira.resolve.ProviderBindings.fromJson(bindingsJson);
            return haxe.Json.stringify(mira.syntax.SemanticTokens.inspect(source,host,resolver(modulesJson),providers),null,"  ");
        });
    }

    public static function usages(source:String,?hostJson:String,?modulesJson:String,?bindingsJson:String):Dynamic {
        return safely(function() {
            final host = hostJson == null ? HostEnvironment.empty() : HostEnvironment.fromJson(hostJson);
            final providers = bindingsJson == null ? null : mira.resolve.ProviderBindings.fromJson(bindingsJson);
            return haxe.Json.stringify(Compiler.usages(source,host,resolver(modulesJson),null,providers),null,"  ");
        });
    }

    // Temporary ABI only. Parse and resolve with the existing compiler;
    // convert the supported expression algebra to the Mira sum representation.
    // No checking, execution, serialization or mutation of the Haxe AST.
    public static function parseBodies(source:String, ?names:{values:Array<String>,callables:Array<String>,selectors:Array<String>}):Dynamic {
        final origins = new mira.syntax.ExpressionOrigins(true);
        try {
            // Resolution descriptors only; allowExterns remains false.
            final host = names == null ? HostEnvironment.empty() : new HostEnvironment(names.values,names.callables,names.selectors);
            final definitions = Compiler.parse(source,host,null,null,origins);
            final bodies:Array<Dynamic> = [];
            final types = new TypeProjection();
            final occurrences:Array<Dynamic> = [];
            final declarationAnnotations:Array<Dynamic> = [];
            final expressionAnnotations:Array<Dynamic> = [];
            // Project the resolver's identities, never infer them from names.
            final bindingIds = new haxe.ds.ObjectMap<Dynamic,Int>();
            final bindings:Array<Dynamic> = [];
            final bindingOccurrences:Array<Dynamic> = [];
            final bindingSites:Array<Dynamic> = [];
            for (event in origins.bindingOccurrences) {
                final binding = event.binding;
                if (!bindingIds.exists(binding)) {
                    final id = bindings.length;
                    bindingIds.set(binding,id);
                    bindings.push({id:id,name:binding.name,kind:binding.kind,anchor:projectAnchor(binding.anchor)});
                }
                bindingOccurrences.push({bindingId:bindingIds.get(binding),declaration:event.declaration,
                    tokens:[for (token in event.tokens) projectAnchor(token)]});
            }
            final globalReferences = [for (event in origins.globalReferences)
                {name:event.name,tokens:[for (token in event.tokens) projectAnchor(token)]}];
            for (d in definitions) {
                if (d.body == null || d.isExtern() || d.scalarValue != null)
                    throw new MiraError("Unsupported declaration in AST projection",d.origin,"unsupported_ast");
                // Keep body projection first, preserving the existing sum-map key order.
                final bodyIndex = bodies.length;
                projectBindingSites(d.origin,origins,bodyIndex,[],bindingIds,bindingSites);
                final body = projectExpression(d.body,origins,d.origin,types,occurrences,bodyIndex,[],expressionAnnotations,bindingIds,bindingSites);
                declarationAnnotations.push(projectDeclarationAnnotation(d,types,bodyIndex));
                bodies.push({
                    name: d.isStatement ? "<expression>" : d.isFunction() ? d.selector() : d.name,
                    kind: d.isStatement ? "ExpressionStatement" : d.isFunction() ? "Function" : "Value",
                    labels: d.labels, parameters: d.parameters,
                    origin: {line:d.origin.line,column:d.origin.column,endLine:d.origin.endLine,endColumn:d.origin.endColumn},
                    body: body
                });
            }
            return {projection:{bodies:bodies,sumMaps:types.sumMaps,origins:occurrences,
                bindings:bindings,bindingOccurrences:bindingOccurrences,globalReferences:globalReferences,bindingSites:bindingSites,
                declarationAnnotations:declarationAnnotations,expressionAnnotations:expressionAnnotations},errors:[]};
        } catch (error:MiraError) {
            final d = error.diagnostic;
            return {projection:{bodies:[],sumMaps:[],origins:[],bindings:[],bindingOccurrences:[],globalReferences:[],bindingSites:[],declarationAnnotations:[],expressionAnnotations:[]},errors:[{code:d.code,message:d.message,locations:d.line == null ? [] :
                [{line:d.line,column:d.column,endLine:d.endLine,endColumn:d.endColumn}]}]};
        }
    }

    // Reconstruct real Haxe Expr constructors, then use the existing projector.
    // No source or context is accepted; no call to parse, check or emit.
    public static function roundTripExpression(root:Dynamic):Dynamic {
        try {
            final restored = ExpressionImport.restore(root);
            final projected = projectExpression(restored,new mira.syntax.ExpressionOrigins(),null,new TypeProjection(),
                [],0,[],[],new haxe.ds.ObjectMap<Dynamic,Int>(),[]);
            return {expression:projected,errors:[]};
        } catch (error:MiraError) {
            final d = error.diagnostic;
            return {expression:root,errors:[{code:d.code,message:d.message,locations:[]}]};
        }
    }

    #if !mira_historical_baseline
    // Only the closed subset, under an empty host environment. The synthetic
    // declaration is required by the existing checker, but has no source span.
    public static function compileClosedExpression(root:Dynamic,targetName:String):Dynamic {
        try {
            final target:Target = switch (targetName) {
                case "js": JavaScript;
                case "php": Php;
                default: throw new MiraError("Unknown target: " + targetName,null,"unsupported_target");
            };
            final anchor = new mira.lex.Token(mira.lex.Token.TokenKind.Word,"result",1,1);
            final definition = new Definition("result",[],[],[],anchor);
            definition.body = ExpressionImport.restore(root,true);
            final output = Compiler.transpileCheckedDefinitions([definition],target,new mira.syntax.ExpressionOrigins(),
                new mira.types.TypeVisibility(),HostEnvironment.empty());
            return {output:output,errors:[]};
        } catch (error:MiraError) {
            final d = error.diagnostic;
            // Do not publish coordinates of the synthetic declaration.
            return {output:"",errors:[{code:d.code,message:d.message,locations:[]}]};
        }
    }

    // Deliberately narrow trusted pass entry: one flat value declaration,
    // a closed expression, no module resolver or host capabilities.
    public static function compileWithClosedPass(source:String,targetName:String,transform:Dynamic->Array<Dynamic>):Dynamic {
        try {
            final target:Target = switch (targetName) {
                case "js": JavaScript;
                case "php": Php;
                default: throw new MiraError("Unknown target: " + targetName,null,"unsupported_target");
            };
            final output = Compiler.transpileChecked(source,target,HostEnvironment.empty(),null,null,null,false,null,null,null,
                function(definitions,origins) {
                    if (definitions.length != 1)
                        throw new MiraError("Closed pass requires exactly one value declaration",null,"unsupported_ast");
                    final d = definitions[0];
                    if (d.modulePath != null || d.isStatement || d.isFunction() || d.isExtern() || d.body == null
                        || d.scalarValue != null || d.isAbstractContract || d.guiPrimitive || d.nameTokens.length == 0)
                        throw new MiraError("Closed pass requires an ordinary flat value declaration",d.origin,"unsupported_ast");
                    final projected = projectExpression(d.body,origins,d.origin,new TypeProjection(),
                        [],0,[],[],new haxe.ds.ObjectMap<Dynamic,Int>(),[]);
                    // Guard the native entry too: no dropping binding or Type
                    // metadata even if a trusted callback bypasses Mira policy.
                    ExpressionImport.restore(projected);
                    final replacements = transform(projected);
                    if (replacements == null || replacements.length != 1)
                        throw new MiraError("Pass rejected expression outside the closed subset",d.origin,"unsupported_ast");
                    if (replacements[0] != projected) {
                        // Only the body changes. Its original node-level origins
                        // are not attributed to newly constructed expressions.
                        d.body = ExpressionImport.restore(replacements[0],true);
                    }
                });
            return {output:output,errors:[]};
        } catch (error:MiraError) {
            final d = error.diagnostic;
            return {output:"",errors:[{code:d.code,message:d.message,locations:d.line == null ? [] :
                [{line:d.line,column:d.column,endLine:d.endLine,endColumn:d.endColumn}]}]};
        }
    }

    // Trusted build-time callback; no source-level macro authority, eval,
    // implicit file access or unchecked emission. Explicit typed slots only.
    public static function compileWithMetaBodies(source:String,targetName:String,hostJson:Null<String>,
        modulesJson:Null<String>,treeShake:Bool,bindingsJson:Null<String>,requests:Array<Dynamic>,
        transform:Dynamic->Dynamic):Dynamic {
        final optimization:Dynamic = {};
        final result = safely(function() {
            final target:Target = switch (targetName) {
                case "js": JavaScript;
                case "php": Php;
                default: throw new MiraError("Unknown target: " + targetName);
            };
            final host = hostJson == null ? HostEnvironment.empty() : HostEnvironment.fromJson(hostJson);
            final providers = bindingsJson == null ? null : mira.resolve.ProviderBindings.fromJson(bindingsJson);
            if (!js.Syntax.code("Array.isArray({0})",requests) || requests.length == 0 || !Reflect.isFunction(transform))
                throw new MiraError("Expected explicit meta slot requests and trusted callback",null,"invalid_meta_slot");
            final pending = new Map<String,Bool>();
            for (request in requests) {
                if (request == null || !Std.isOfType(request.modulePath,String) || !Std.isOfType(request.selector,String))
                    throw new MiraError("Invalid meta slot request",null,"invalid_meta_slot");
                final path:String = request.modulePath;
                final key = mira.resolve.ModuleIdentity.qualify(path == "" ? null : path,request.selector);
                if (pending.exists(key)) throw new MiraError("Duplicate meta slot " + key,null,"invalid_meta_slot");
                pending.set(key,true);
            }
            return Compiler.transpileChecked(source,target,host,null,resolver(modulesJson),null,treeShake,optimization,providers,null,
                function(_definitions,_origins) {
                    final missing = [for (key in pending.keys()) key];
                    if (missing.length > 0) {
                        missing.sort(Reflect.compare);
                        throw new MiraError("Missing meta slots: " + missing.join(", "),null,"invalid_meta_slot");
                    }
                },
                function(definition,symbols,types,origins) {
                    if (!definition.isFunction()) return null;
                    final key = mira.resolve.ModuleIdentity.qualify(definition.modulePath,definition.selector());
                    if (!pending.exists(key)) return null;
                    if (definition.isExtern() || definition.isAbstractContract || definition.scalarValue != null
                        || definition.typeParameters.length != 0 || definition.resultAnnotation == null
                        || definition.parameterAnnotations.length != definition.parameters.length
                        || Lambda.exists(definition.parameterAnnotations,t -> t == null)
                        || definition.bodyTokens.length != 1
                        || definition.bodyTokens[0].kind != mira.lex.Token.TokenKind.Text
                        || definition.bodyTokens[0].value != "Mira Meta slot")
                        throw new MiraError("Meta slot requires explicit monomorphic signature and exact marker body",definition.origin,"invalid_meta_slot");
                    final slot = {modulePath:definition.modulePath == null ? "" : definition.modulePath,
                        selector:definition.selector(),parameters:definition.parameters.copy()};
                    final expansion:Dynamic = transform(slot);
                    if (expansion == null || expansion.tag != "Ok") {
                        final message = expansion != null && expansion.tag == "Err" && Std.isOfType(expansion.value,String)
                            ? (cast expansion.value:String) : "Invalid transformer result";
                        throw new MiraError("Meta transformer: " + message,definition.origin,"meta_transform");
                    }
                    final body = new MetaBodyImport(definition,symbols,types,origins).restore(expansion.value);
                    pending.remove(key);
                    return body;
                });
        });
        if (treeShake && result.ok) Reflect.setField(result,"optimization",optimization);
        return result;
    }

    // M2b: the caller supplies named concrete modules and a trusted Mira
    // transformer. Exports remain governed by their ordinary interfaces.
    public static function compileWithMetaDeclarations(source:String,targetName:String,hostJson:Null<String>,
        modulesJson:Null<String>,treeShake:Bool,bindingsJson:Null<String>,requests:Array<String>,
        transform:Dynamic->Dynamic):Dynamic {
        final optimization:Dynamic = {};
        final result = safely(function() {
            final target:Target = switch (targetName) {
                case "js": JavaScript;
                case "php": Php;
                default: throw new MiraError("Unknown target: " + targetName);
            };
            final host = hostJson == null ? HostEnvironment.empty() : HostEnvironment.fromJson(hostJson);
            final providers = bindingsJson == null ? null : mira.resolve.ProviderBindings.fromJson(bindingsJson);
            if (!js.Syntax.code("Array.isArray({0})",requests) || requests.length == 0 || !Reflect.isFunction(transform))
                throw new MiraError("Expected explicit meta module requests and trusted callback",null,"invalid_meta_slot");
            final pending = new Map<String,Bool>();
            for (path in requests) {
                if (!Std.isOfType(path,String) || path == "" || pending.exists(path))
                    throw new MiraError("Invalid or duplicate meta module request",null,"invalid_meta_slot");
                pending.set(path,true);
            }
            final bodies = new haxe.ds.ObjectMap<Definition,Dynamic>();
            return Compiler.transpileChecked(source,target,host,null,resolver(modulesJson),null,treeShake,optimization,providers,null,
                function(_definitions,_origins) {
                    if (pending.keys().hasNext() || bodies.keys().hasNext())
                        throw new MiraError("Unresolved meta declarations or module requests",null,"invalid_meta_slot");
                },
                function(definition,symbols,types,origins) {
                    if (!bodies.exists(definition)) return null;
                    final body = new MetaBodyImport(definition,symbols,types,origins).restore(bodies.get(definition));
                    bodies.remove(definition);
                    return body;
                },
                function(path,types,aliases,visibility,local,anchor) {
                    if (!pending.exists(path)) return [];
                    final projection = new TypeProjection(true,visibility,path);
                    final keys = [for (name in types.keys()) name];
                    keys.sort(Reflect.compare);
                    final names:Array<Dynamic> = [];
                    final entries:Array<Dynamic> = [];
                    for (name in keys) {
                        final t = types.get(name);
                        entries.push({name:name,type:projection.project(t,anchor)});
                        final identity = switch(t) {
                            case NamedType(id,_) | ParametricNamedType(id,_,_) | SumType(id,_,_) | SumReference(id,_,_) | OpaqueType(id,_) | StructuralType(id,_): id;
                            default: null;
                        };
                        if (identity != null) names.push({identity:identity,name:name});
                    }
                    final aliasKeys = [for (name in aliases.keys()) name];
                    aliasKeys.sort(Reflect.compare);
                    final aliasEntries = [for (name in aliasKeys) {
                        final alias = aliases.get(name);
                        {name:name,arity:alias.arity,body:projection.project(alias.body,anchor)};
                    }];
                    final headers:Array<Dynamic> = [];
                    for (d in local) if (!d.isStatement) {
                        headers.push({name:d.isFunction() ? d.selector() : d.name,parameters:d.parameters.copy(),
                            annotations:projectDeclarationAnnotation(d,projection,headers.length)});
                    }
                    final expansion:Dynamic = transform({modulePath:path,types:entries,aliases:aliasEntries,
                        nominalNames:names,headers:headers,sumMaps:projection.sumMaps});
                    if (expansion == null || expansion.tag != "Ok"
                        || !js.Syntax.code("Array.isArray({0})",expansion.value))
                        throw new MiraError("Meta declaration transformer rejected module " + path,anchor,"meta_transform");
                    final declarations:Array<Dynamic> = expansion.value;
                    if (declarations.length > 256)
                        throw new MiraError("Meta declaration count exceeds limit",anchor,"invalid_meta_ast");
                    final definitions:Array<Definition> = [];
                    for (declaration in declarations) {
                        final definition = MetaDeclarationImport.restore(declaration,types,anchor);
                        definitions.push(definition);
                        bodies.set(definition,declaration.expansion);
                    }
                    pending.remove(path);
                    return definitions;
                });
        });
        if (treeShake && result.ok) Reflect.setField(result,"optimization",optimization);
        return result;
    }

    // M2e: trusted identity-addressed edits on closed expression islands.
    // Parse once, check original program, preserve binding metadata, then
    // check the transformed program and emit with fresh inference evidence.
    public static function compileWithExistingMeta(source:String,targetName:String,hostJson:Null<String>,
        modulesJson:Null<String>,treeShake:Bool,bindingsJson:Null<String>,requests:Array<Dynamic>,
        transform:Dynamic->Dynamic):Dynamic {
        final optimization:Dynamic = {};
        final reports:Array<Dynamic> = [];
        final result = safely(function() {
            final target:Target = switch (targetName) {
                case "js": JavaScript;
                case "php": Php;
                default: throw new MiraError("Unknown target: " + targetName);
            };
            final host = hostJson == null ? HostEnvironment.empty() : HostEnvironment.fromJson(hostJson);
            final providers = bindingsJson == null ? null : mira.resolve.ProviderBindings.fromJson(bindingsJson);
            if (!js.Syntax.code("Array.isArray({0})",requests) || requests.length == 0 || !Reflect.isFunction(transform))
                throw new MiraError("Expected explicit existing declaration requests",null,"invalid_meta_slot");
            final pending = new Map<String,Bool>();
            for (request in requests) {
                if (request == null || !Std.isOfType(request.modulePath,String) || !Std.isOfType(request.name,String))
                    throw new MiraError("Invalid existing meta request",null,"invalid_meta_slot");
                final key = mira.resolve.ModuleIdentity.qualify(request.modulePath == "" ? null : request.modulePath,request.name);
                if (pending.exists(key)) throw new MiraError("Duplicate existing meta request",null,"invalid_meta_slot");
                pending.set(key,true);
            }
            final origins = new mira.syntax.ExpressionOrigins(true);
            final visibility = new mira.types.TypeVisibility();
            final definitions = Compiler.parse(source,host,resolver(modulesJson),null,origins,visibility,providers,true);
            final original = new mira.types.TypeChecker(origins,host,null,visibility).check(definitions);
            final bindingIds = new haxe.ds.ObjectMap<Dynamic,Int>();
            final bindings:Array<Dynamic> = [];
            for (event in origins.bindingOccurrences) if (!bindingIds.exists(event.binding)) {
                final binding = event.binding;
                final id = bindings.length;
                bindingIds.set(binding,id);
                bindings.push({id:id,name:binding.name,kind:binding.kind,anchor:projectAnchor(binding.anchor)});
            }
            for (d in definitions) {
                final key = d.isFunction() ? d.selector() : d.name;
                if (!pending.exists(key) || d.isStatement) continue;
                if (d.body == null || d.isExtern() || d.isAbstractContract || d.scalarValue != null || d.guiPrimitive
                    || d.bodyTokens.length == 0)
                    throw new MiraError("Unsupported existing meta declaration",d.origin,"invalid_meta_slot");
                final links = new js.lib.WeakMap<Expr>();
                final occurrences:Array<Dynamic> = [];
                final annotations:Array<Dynamic> = [];
                final sites:Array<Dynamic> = [];
                final types = new TypeProjection(false,visibility,d.modulePath);
                projectBindingSites(d.origin,origins,0,[],bindingIds,sites);
                final body = projectExpression(d.body,origins,d.origin,types,occurrences,0,[],annotations,bindingIds,sites,links);
                final declarationAnnotation = projectDeclarationAnnotation(d,types,0);
                final used = new Map<Int,Bool>();
                for (site in sites) used.set(site.bindingId,true);
                for (occurrence in occurrences) for (id in (cast occurrence.bindingId:Array<Int>)) used.set(id,true);
                final input = {modulePath:d.modulePath == null ? "" : d.modulePath,name:key,body:body,
                    origins:occurrences,expressionAnnotations:annotations,bindingSites:sites,
                    bindings:[for (binding in bindings) if (used.exists(binding.id)) binding],
                    declarationAnnotation:declarationAnnotation,sumMaps:types.sumMaps};
                final edits:Dynamic = transform(input);
                if (edits == null || edits.tag != "Ok" || !js.Syntax.code("Array.isArray({0})",edits.value))
                    throw new MiraError("Existing meta transformer rejected " + key,d.origin,"meta_transform");
                final rewrite = new MetaExistingRewrite(d,origins,links);
                d.body = rewrite.apply(edits.value);
                reports.push({name:key,reused:rewrite.reused,rebuilt:rewrite.rebuilt,replaced:rewrite.replaced,
                    annotated:rewrite.annotated,bindingSites:rewrite.sites,anchored:rewrite.anchored,selectorLabels:rewrite.labels});
                pending.remove(key);
            }
            if (pending.keys().hasNext()) throw new MiraError("Missing existing meta declarations",null,"invalid_meta_slot");
            return Compiler.transpileCheckedDefinitions(definitions,target,origins,visibility,host,null,treeShake,optimization,null,
                function(checked) {
                    // Compare canonical type schemas, not AST serialization.
                    for (i in 0...original.length)
                        if (original[i].name != checked[i].name || haxe.Json.stringify(original[i].schema) != haxe.Json.stringify(checked[i].schema))
                            throw new MiraError("Existing meta changed declaration type",definitions[i].origin,"invalid_meta_ast");
                });
        });
        if (result.ok) {
            Reflect.setField(result,"meta",reports);
            if (treeShake) Reflect.setField(result,"optimization",optimization);
        }
        return result;
    }

    #end

    static function astValue(tag:String,value:Dynamic):Dynamic return {tag:tag,value:value};

    static function projectAnchor(token:mira.lex.Token):Dynamic return {
        line:token.line,column:token.column,endLine:token.endLine,endColumn:token.endColumn
    };

    static function projectDeclarationAnnotation(d:Definition,types:TypeProjection,bodyIndex:Int):Dynamic return {
        bodyIndex:bodyIndex,typeParameters:d.typeParameters.copy(),
        parameterTypes:[for (annotation in d.parameterAnnotations) projectOptionalType(annotation,types,d.origin)],
        resultType:projectOptionalType(d.resultAnnotation,types,d.resultAnnotationOrigin == null ? d.origin : d.resultAnnotationOrigin),
        resultAnchor:d.resultAnnotationOrigin == null ? [] : [projectAnchor(d.resultAnnotationOrigin)],
        parameterAnchors:[for (token in d.parameterOrigins) projectAnchor(token)],
        publicSignature:d.hasPublicSignature
    };

    static function projectOptionalType(annotation:Null<Type>,types:TypeProjection,at:mira.lex.Token):Array<Dynamic>
        return annotation == null ? [] : [types.project(annotation,at)];

    static function projectBindingSites(owner:Dynamic,origins:mira.syntax.ExpressionOrigins,bodyIndex:Int,path:Array<Int>,
        bindingIds:haxe.ds.ObjectMap<Dynamic,Int>,bindingSites:Array<Dynamic>):Void {
        final sites = origins.sitesOf(owner);
        if (sites != null) for (site in sites) {
            final id = bindingIds.get(site.binding);
            if (id == null) throw "Missing binding identity for declaration site";
            bindingSites.push({bindingId:id,bodyIndex:bodyIndex,path:path,kind:site.kind,slot:site.slot});
        }
    }

    static function projectExpression(e:Expr,origins:mira.syntax.ExpressionOrigins,fallback:mira.lex.Token,types:TypeProjection,
        occurrences:Array<Dynamic>,bodyIndex:Int,path:Array<Int>,expressionAnnotations:Array<Dynamic>,bindingIds:haxe.ds.ObjectMap<Dynamic,Int>,bindingSites:Array<Dynamic>,?links:js.lib.WeakMap<Expr>):Dynamic {
        projectBindingSites(e,origins,bodyIndex,path,bindingIds,bindingSites);
        final anchor = origins.get(e);
        final at = anchor == null ? fallback : anchor;
        final labels = origins.labelsOf(e);
        // Fallback anchors are for errors only, never attributed to a source occurrence.
        final extent = anchor == null ? null : anchor.expression;
        final binding = origins.bindingOf(e);
        final bindingId = binding == null ? null : bindingIds.get(binding);
        occurrences.push({
            bodyIndex:bodyIndex,path:path,
            anchor:anchor == null ? [] : [projectAnchor(anchor)],
            extent:extent == null ? [] : [{line:extent.line,column:extent.column,endLine:extent.endLine,endColumn:extent.endColumn}],
            selectorLabels:labels == null ? [] : [for (label in labels) projectAnchor(label)],
            bindingId:bindingId == null ? [] : [bindingId]
        });
        final annotations = origins.annotations(e);
        if (annotations != null) expressionAnnotations.push({
            bodyIndex:bodyIndex,path:path,types:[for (annotation in annotations) projectOptionalType(annotation,types,at)]
        });
        var ordinal = 0;
        final child = (node:Expr) -> projectExpression(node,origins,at,types,occurrences,bodyIndex,path.concat([ordinal++]),expressionAnnotations,bindingIds,bindingSites,links);
        final projected:Dynamic = switch (e) {
            case Name(name): astValue("AstName",name);
            case Numeric(number): astValue("AstNumeric",number);
            case Text(text): astValue("AstText",text);
            case BooleanLiteral(value): astValue("AstBoolean",value);
            case FieldGet(record,key): astValue("AstFieldGet",{record:child(record),key:key});
            case Conditional(condition,whenTrue,whenFalse):
                astValue("AstConditional",{condition:child(condition),whenTrue:child(whenTrue),whenFalse:child(whenFalse)});
            case Sequence(items): astValue("AstSequence",[for (item in items) child(item)]);
            case Block(parameters,body): astValue("AstBlock",{parameters:parameters.copy(),body:child(body)});
            case Binary(symbol,left,right): astValue("AstBinary",{symbol:symbol,left:child(left),right:child(right)});
            case Call(selector,args): astValue("AstCall",{selector:selector,arguments:[for (arg in args) child(arg)]});
            case Apply(callee,arg):
                if (arg == null) astValue("AstApplyNullary",child(callee))
                else astValue("AstApply",{callee:child(callee),argument:child(arg)});
            case Record(keys,values):
                astValue("AstRecord",[for (i in 0...keys.length) {key:keys[i],value:child(values[i])}]);
            case Steps(items): astValue("AstSteps",[for (item in items) child(item)]);
            case Local(name,value): astValue("AstLocal",{name:name,value:child(value)});
            case FieldAccessor(key): astValue("AstFieldAccessor",key);
            case FieldSection(key): astValue("AstFieldSection",key);
            case OperatorSection(symbol,left,right):
                astValue("AstOperatorSection",{symbol:symbol,left:child(left),right:child(right)});
            case Section(selector,args): astValue("AstSection",{selector:selector,arguments:[for (arg in args) child(arg)]});
            case Placeholder: {tag:"AstPlaceholder"};
            case HostRef(name): astValue("AstHostRef",name);
            case HostCall(selector,args): astValue("AstHostCall",{selector:selector,arguments:[for (arg in args) child(arg)]});
            case HostSection(selector,args): astValue("AstHostSection",{selector:selector,arguments:[for (arg in args) child(arg)]});
            case Match(input,tags,handlers):
                astValue("AstMatch",{input:child(input),alternatives:[for (i in 0...tags.length) {tag:tags[i],handler:child(handlers[i])}]});
            case Validate(input,required,success,failure):
                astValue("AstValidate",{input:child(input),required:types.project(required,at),success:child(success),failure:child(failure)});
            case OptionalFieldGet(record,key,option):
                astValue("AstOptionalFieldGet",{record:child(record),key:key,option:types.project(option,at)});
            case ValidateResult(input,required,result):
                astValue("AstValidateResult",{input:child(input),required:types.project(required,at),result:types.project(result,at)});
            case Variant(sum,tag,payload):
                final projected = types.project(sum,at);
                if (payload == null) astValue("AstVariantNullary",{sum:projected,tag:tag})
                else astValue("AstVariant",{sum:projected,tag:tag,payload:child(payload)});

        };
        if (links != null) links.set(projected,e);
        return projected;
    }

    public static function ast(source:String, ?hostJson:String, ?modulesJson:String):Dynamic {
        return safely(function() {
            final host = hostJson == null ? HostEnvironment.empty()
                : HostEnvironment.fromJson(hostJson);
            final definitions = Compiler.parse(source, host, resolver(modulesJson),null,null,null,null,true);
            final tree:Array<Dynamic> = [];
            for (definition in definitions) {
                final node:Dynamic = {
                    kind: definition.isStatement ? "ExpressionStatement"
                        : definition.isFunction() ? "Function" : "Value",
                    line: definition.origin.line,
                    column: definition.origin.column,
                    body: definition.isExtern() ? {kind:"NativeExtern",js:definition.externJs != null,php:definition.externPhp != null} : expression(definition.body)
                };
                if (definition.scalarValue != null) Reflect.setField(node,"scalarEncoding",expression(definition.scalarValue));
                if (definition.origin.file != null) Reflect.setField(node, "file", definition.origin.file);
                if (definition.modulePath != null) {
                    Reflect.setField(node, "module",definition.modulePath);
                    Reflect.setField(node, "exported",definition.isExported);
                    if (definition.hasPublicSignature) Reflect.setField(node,"explicitSignature",true);
                }
                if (definition.isFunction()) {
                    Reflect.setField(node, "selector", definition.selector());
                    Reflect.setField(node, "name", definition.selector());
                    Reflect.setField(node, "labels", definition.labels);
                    Reflect.setField(node, "parameters", definition.parameters);
                } else {
                    Reflect.setField(node, "name",
                        definition.isStatement ? "<expression>" : definition.name);
                }
                tree.push(node);
            }
            return haxe.Json.stringify({kind: "Program", definitions: tree}, null, "  ");
        });
    }

    public static function interfaces(source:String,?hostJson:String,?modulesJson:String,?bindingsJson:String):Dynamic {
        return safely(function() {
            final host = hostJson == null ? HostEnvironment.empty() : HostEnvironment.fromJson(hostJson);
            final providers = bindingsJson == null ? null : mira.resolve.ProviderBindings.fromJson(bindingsJson);
            return haxe.Json.stringify(Compiler.interfaces(source,host,resolver(modulesJson),null,providers),null,"  ");
        });
    }

    public static function verifyContract(source:String,provider:String,contract:String,?hostJson:String,?modulesJson:String):Dynamic {
        return safely(function() {
            final host = hostJson == null ? HostEnvironment.empty() : HostEnvironment.fromJson(hostJson);
            return haxe.Json.stringify(mira.types.ContractVerifier.verify(source,provider,contract,host,resolver(modulesJson)),null,"  ");
        });
    }

    // Compose existing real trace and checked report; no source re-parsing in UI.
    public static function exploreModules(source:String,?hostJson:String,?modulesJson:String,?bindingsJson:String):Dynamic {
        final traced = Bridge.trace(source,hostJson,modulesJson,bindingsJson);
        if (!traced.ok) return traced;
        final checked = check(source,hostJson,modulesJson,bindingsJson);
        if (!checked.ok) return checked;
        return safely(function() {
            final info:Dynamic = haxe.Json.parse(traced.output);
            final types:Array<Dynamic> = haxe.Json.parse(checked.output);
            final byName = new Map<String,Dynamic>();
            final privateByModule = new Map<String,Array<Dynamic>>();
            for (row in types) {
                if (row.name != "<expression>") byName.set(row.name,row);
                if (row.module != null && row.exported == false) {
                    final path:String = row.module;
                    if (!privateByModule.exists(path)) privateByModule.set(path,[]);
                    privateByModule.get(path).push({name:row.name,type:row.type,line:row.line,column:row.column,file:row.file});
                }
            }
            final interfaces:Array<Dynamic> = info.interfaces;
            for (item in interfaces) {
                final exports:Array<Dynamic> = item.exports;
                for (symbol in exports) Reflect.setField(symbol,"signature",byName.get(symbol.name));
                final forwarded:Array<Dynamic> = item.reexports;
                if (forwarded != null) for (symbol in forwarded) if (symbol.kind != "type" && symbol.kind != "typeAlias")
                    Reflect.setField(symbol,"signature",byName.get(symbol.target));
                Reflect.setField(item,"privateDeclarations",privateByModule.exists(item.module) ? privateByModule.get(item.module) : []);
            }
            return haxe.Json.stringify({interfaces:interfaces,dependencies:info.moduleDependencies},null,"  ");
        });
    }

    // Exposes actual compiler intermediate data, not a reconstructed diagram.
    // The raw declarations are collected before expression resolution.
    public static function trace(source:String, ?hostJson:String, ?modulesJson:String, ?bindingsJson:String):Dynamic {
        return safely(function() {
            final host = hostJson == null ? HostEnvironment.empty()
                : HostEnvironment.fromJson(hostJson);
            final publicTypes = new Map<String,Array<String>>();
            final moduleTypes = new Map<String,Map<String,mira.types.Type>>();
            final moduleEdges:Array<Dynamic> = [];
            final publicTypeAliases = new Map<String,Map<String,mira.syntax.AliasTemplate>>();
            final abstractModules:Array<String> = [];
            final providers = bindingsJson == null ? null : mira.resolve.ProviderBindings.fromJson(bindingsJson);
            final reexports = new Map<String,Array<Dynamic>>();
            final visibility = new mira.types.TypeVisibility();
            final raw = [for (d in mira.Modules.collect(source, resolver(modulesJson),null,null,moduleTypes,publicTypes,null,visibility,reexports,moduleEdges,providers,true,true,abstractModules,null,null,publicTypeAliases)) d.canonical()];
            final exportsByModule = new Map<String,Array<Dynamic>>();
            for (d in raw) if (d.modulePath != null && d.isExported) {
                if (!exportsByModule.exists(d.modulePath)) exportsByModule.set(d.modulePath,[]);
                exportsByModule.get(d.modulePath).push({name:d.isFunction() ? d.selector() : d.name,kind:d.isFunction() ? "selector" : "value"});
            }
            final moduleInterfaces:Array<Dynamic> = [];
            final paths = [for (path in publicTypes.keys()) path];
            paths.sort(Reflect.compare);
            for (path in paths) moduleInterfaces.push({
                module:path,
                types:publicTypes.get(path),
                typeIdentities:[for (name in publicTypes.get(path)) {
                    final type = moduleTypes.get(path).get(name);
                    switch (type) {
                        case NamedType(id,_): {name:name,identity:id,arity:0,opaque:visibility.opaqueNames.exists(id)};
                        case OpaqueType(id,args) | ParametricNamedType(id,_,args) | SumType(id,_,args) | SumReference(id,_,args): {name:name,identity:id,arity:args.length,opaque:visibility.opaqueNames.exists(id)};
                        default: throw new MiraError("Expected nominal public type " + name);
                    }
                }],
                opaqueTypes:[for (name in publicTypes.get(path)) if (switch (moduleTypes.get(path).get(name)) {
                    case NamedType(id,_) | OpaqueType(id,_) | ParametricNamedType(id,_,_) | SumType(id,_,_) | SumReference(id,_,_): visibility.opaqueNames.exists(id);
                    default: false;
                }) name],
                exports:exportsByModule.exists(path) ? exportsByModule.get(path) : []
            });
            for (item in moduleInterfaces) {
                final aliases = publicTypeAliases.get(item.module);
                if (aliases != null && aliases.keys().hasNext()) {
                    final names = [for (name in aliases.keys()) name];
                    names.sort(Reflect.compare);
                    Reflect.setField(item,"typeAliases",[for (name in names) {name:name,arity:aliases.get(name).arity}]);
                }
                if (abstractModules.indexOf(item.module) >= 0) Reflect.setField(item,"abstractContract",true);
                final forwarded = reexports.get(item.module);
                if (forwarded != null && forwarded.length > 0) {
                    Reflect.setField(item,"reexports",forwarded);
                    final opaque:Array<String> = item.opaqueTypes;
                    for (symbol in forwarded) if (symbol.kind == "type" && symbol.opaque && opaque.indexOf(symbol.name) < 0)
                        opaque.push(symbol.name);
                    opaque.sort(Reflect.compare);
                }
            }
            final symbols = new Symbols(raw, host);
            final declarations:Array<Dynamic> = [];
            for (definition in raw) {
                declarations.push({
                    name: definition.isStatement ? "<expression>"
                        : definition.isFunction() ? definition.selector() : definition.name,
                    kind: definition.isStatement ? "ExpressionStatement"
                        : definition.isFunction() ? "Function" : "Value",
                    parameters: definition.parameters,
                    line: definition.origin.line,
                    column: definition.origin.column,
                    bodyTokens: [for (token in definition.bodyTokens) {
                        kind: Std.string(token.kind),
                        value: token.value,
                        line: token.line,
                        column: token.column
                    }]
                });
            }
            final signatures:Array<Dynamic> = [];
            for (definition in raw) {
                if (!definition.isStatement) {
                    signatures.push({
                        name: definition.isFunction() ? definition.selector() : definition.name,
                        kind: definition.isFunction() ? "selector" : "value",
                        parameters: definition.parameters,
                        line: definition.origin.line,
                        column: definition.origin.column
                    });
                }
            }
            for (selector in Symbols.nativeSelectors())
                if (!symbols.isHostSelector(selector)) signatures.push({name: selector, kind: "native selector"});
            for (name in host.values) signatures.push({name: name, kind: "host value"});
            for (name in host.callables) signatures.push({name: name, kind: "host callable"});
            for (name in host.selectors) signatures.push({name: name, kind: "host selector"});
            return haxe.Json.stringify({
                declarations: declarations,
                symbols: signatures,
                declaredFunctions: raw.length,
                compiledNames: symbols.hostNames,
                interfaces: moduleInterfaces,
                moduleDependencies:moduleEdges
            }, null, "  ");
        });
    }

    static function expression(value:Null<Expr>):Dynamic {
        if (value == null) return null;
        return switch (value) {
            case Name(name): {kind: "Name", value: name};
            case HostRef(name): {kind: "HostRef", name: name};
            case Numeric(number): {kind: "Number", value: number};
            case Text(text): {kind: "Text", value: text};
            case BooleanLiteral(value): {kind: "Boolean", value: value};
            case FieldAccessor(key): {kind: "FieldAccessor", key: key};
            case FieldGet(record, key):
                {kind: "FieldGet", record: expression(record), key: key};
            case OptionalFieldGet(record,key,_):
                {kind:"OptionalFieldGet",record:expression(record),key:key};
            case FieldSection(key):
                {kind: "FieldSection", key: key};
            case Match(input,tags,handlers):
                {kind:"Match",input:expression(input),alternatives:[for (i in 0...tags.length) {tag:tags[i],handler:expression(handlers[i])}]};
            case Variant(sum,tag,payload):
                {kind:"Variant", sum:switch(sum){case SumType(name,_,_):name;default:null;},tag:tag,payload:expression(payload)};
            case ValidateResult(input,required,_):
                final choices = mira.types.TextChoices.ofType(required);
                final grammar = mira.grammar.GrammarMachine.ofType(required);
                final length = mira.types.ListLengths.ofType(required);
                if (length != null) {kind:"ValidateResult",input:expression(input),length:length.schema()}
                else if (grammar != null) {kind:"ValidateResult",input:expression(input),grammar:grammar.schema()}
                else if (choices != null) {kind:"ValidateResult",input:expression(input),textChoices:choices.values}
                else {kind:"ValidateResult",input:expression(input),numericRange:mira.types.NumericRange.ofType(required).schema()};
            case Validate(input,required,success,failure):
                final choices = mira.types.TextChoices.ofType(required);
                final grammar = mira.grammar.GrammarMachine.ofType(required);
                final length = mira.types.ListLengths.ofType(required);
                if (length != null) {kind:"Validate",input:expression(input),length:length.schema(),success:expression(success),failure:expression(failure)}
                else if (grammar != null) {kind:"Validate",input:expression(input),grammar:grammar.schema(),success:expression(success),failure:expression(failure)}
                else if (choices != null) {kind:"Validate",input:expression(input),textChoices:choices.values,success:expression(success),failure:expression(failure)}
                else {kind:"Validate", input:expression(input), numericRange:mira.types.NumericRange.ofType(required).schema(),
                    integer:mira.types.NumericRange.integerType(required), success:expression(success), failure:expression(failure)};
            case Conditional(predicate, whenTrue, whenFalse):
                {kind: "Conditional", condition: expression(predicate),
                    whenTrue: expression(whenTrue), whenFalse: expression(whenFalse)};
            case Sequence(items):
                {kind: "Sequence", items: [for (item in items) expression(item)]};
            case Block(parameters, body):
                {kind: "Block", parameters: parameters, body: expression(body)};
            case Steps(expressions):
                {kind: "Steps", expressions: [for (item in expressions) expression(item)]};
            case Local(name, initializer):
                {kind: "Local", name: name, value: expression(initializer)};
            case Record(keys, values):
                {kind: "Record", fields: [for (index in 0...keys.length)
                    {key: keys[index], value: expression(values[index])}]};
            case Binary(symbol, left, right):
                {kind: "Binary", symbol: symbol, left: expression(left), right: expression(right)};
            case OperatorSection(symbol, left, right):
                {kind: "OperatorSection", symbol: symbol,
                    left: expression(left), right: expression(right)};
            case Call(selector, args):
                {kind: "Call", selector: selector, arguments: [for (arg in args) expression(arg)]};
            case HostCall(selector, args):
                {kind: "HostCall", selector: selector, arguments: [for (arg in args) expression(arg)]};
            case Section(selector, args):
                {kind: "Section", selector: selector, arguments: [for (arg in args) expression(arg)]};
            case HostSection(selector, args):
                {kind: "HostSection", selector: selector, arguments: [for (arg in args) expression(arg)]};
            case Placeholder: {kind: "Placeholder"};
            case Apply(callee, arg):
                {kind: "Apply", callee: expression(callee), argument: expression(arg)};
        };
    }

    static function safely(produce:Void->String):Dynamic {
        try {
            return {ok: true, output: produce()};
        } catch (error:MiraError) {
            return {ok: false, message: error.message, diagnostic: error.diagnostic};
        } catch (error:haxe.Exception) {
            return {ok: false, message: error.message};
        } catch (error:Dynamic) {
            return {ok: false, message: Std.string(error)};
        }
    }
}
